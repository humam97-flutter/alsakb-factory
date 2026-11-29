"use server";

import { revalidatePath } from "next/cache";
import { can, getMe } from "@/lib/auth";
import { dbError } from "@/lib/form";
import { checkRow, SPECS, type Kind, type Row } from "@/lib/import-spec";
import { supabase } from "@/lib/supabase/server";

export type ImportResult = { ok: boolean; message: string; inserted: number; updated: number; skipped: number; failed: { line: number; error: string }[] };

const BATCH = 500;
const key = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const chunks = <T,>(a: T[]) => Array.from({ length: Math.ceil(a.length / BATCH) }, (_, i) => a.slice(i * BATCH, (i + 1) * BATCH));

// يحفظ السطور المربوطة من ملف Excel. cells = لكل سطر: مفتاح العمود ← النص الخام، ورقم السطر بالملف
export async function importRows(kind: Kind, payload: string, updateExisting: boolean): Promise<ImportResult> {
  const res: ImportResult = { ok: false, message: "", inserted: 0, updated: 0, skipped: 0, failed: [] };
  const spec = SPECS[kind];
  if (!spec) return { ...res, message: "نوع غير معروف." };
  const me = await getMe();
  if (!spec.who(me.role)) return { ...res, message: "ليس لديك صلاحية لاستيراد هذا النوع." };
  const finance = can.finance(me.role);
  let input: { line: number; cells: Record<string, string> }[];
  try {
    input = JSON.parse(payload);
  } catch {
    return { ...res, message: "بيانات غير صالحة." };
  }
  if (!Array.isArray(input) || !input.length) return { ...res, message: "ماكو سطور للاستيراد." };
  if (input.length > 5000) return { ...res, message: "الحد الأقصى 5000 سطر بالمرة الوحدة. قسّم الملف." };

  // نعيد الفحص بالسيرفر وما نعتمد على المتصفح
  const good: { line: number; row: Row }[] = [];
  for (const r of input) {
    const c = checkRow(spec, r.cells ?? {}, finance);
    if (c.errors.length) res.failed.push({ line: r.line, error: c.errors.join("، ") });
    else good.push({ line: r.line, row: c.row });
  }
  const db = await supabase();
  const fail = (lines: number[], e: { message: string; code?: string }) => lines.forEach((line) => res.failed.push({ line, error: dbError(e) }));

  if (kind === "plates") {
    for (const part of chunks(good)) {
      const rows = part.flatMap(({ row }) =>
        Array.from({ length: Number(row.count ?? 1) }, () => ({
          grade: String(row.grade).trim(),
          thickness: row.thickness, length_mm: row.length_mm, width_mm: row.width_mm,
          heat_no: row.heat_no, cert_no: row.cert_no, price_kg: row.price_kg ?? 0, location: row.location,
          ...(row.received_on ? { received_on: row.received_on } : {}),
          notes: row.notes ?? "استيراد من Excel",
        })),
      );
      const { error } = await db.from("plates").insert(rows);
      if (error) fail(part.map((p) => p.line), error);
      else res.inserted += rows.length;
    }
    revalidatePath("/cutting");
  } else {
    // الموجود بنفس الاسم
    const nameKey = spec.nameKey!;
    const { data: existing, error: e0 } = await db.from(spec.table).select("*").limit(20000);
    if (e0) return { ...res, message: dbError(e0) };
    const byName = new Map(((existing ?? []) as unknown as Record<string, unknown>[]).map((x) => [key(x[nameKey]), String(x.id)]));
    // التكرار داخل الملف نفسه: آخر سطر يغلب
    const seen = new Map<string, { line: number; row: Row }>();
    for (const g of good) {
      const k = key(g.row[nameKey]);
      if (seen.has(k)) res.skipped++;
      seen.set(k, g);
    }
    const fields = (row: Row) => {
      const o: Record<string, unknown> = {};
      for (const c of spec.cols) {
        // الأجر بجدول منفصل، والكمية تدخل كحركة مخزن
        if (c.finance || c.key === "qty") continue;
        if (row[c.key] !== null && row[c.key] !== undefined) o[c.key] = typeof row[c.key] === "string" ? String(row[c.key]).trim() : row[c.key];
      }
      return o;
    };
    const toInsert: { line: number; row: Row }[] = [];
    const toUpdate: { line: number; row: Row; id: string }[] = [];
    for (const g of seen.values()) {
      const id = byName.get(key(g.row[nameKey]));
      if (id) {
        if (updateExisting && kind !== "materials") toUpdate.push({ ...g, id });
        else res.skipped++;
      } else toInsert.push(g);
    }
    const idOf = new Map<number, string>();
    for (const part of chunks(toInsert)) {
      const { data, error } = await db.from(spec.table).insert(part.map((g) => fields(g.row))).select("id");
      if (error) fail(part.map((p) => p.line), error);
      else {
        res.inserted += part.length;
        (data ?? []).forEach((d, i) => idOf.set(part[i].line, String((d as { id: string }).id)));
      }
    }
    for (const g of toUpdate) {
      const { error } = await db.from(spec.table).update(fields(g.row)).eq("id", g.id);
      if (error) fail([g.line], error);
      else {
        res.updated++;
        idOf.set(g.line, g.id);
      }
    }
    // الأجر اليومي للعمال
    if (kind === "workers" && finance) {
      const wages = [...toInsert, ...toUpdate].filter((g) => g.row.daily_wage !== null && idOf.has(g.line)).map((g) => ({ worker_id: idOf.get(g.line)!, daily_wage: g.row.daily_wage, currency: g.row.currency ?? "IQD" }));
      for (const part of chunks(wages)) {
        const { error } = await db.from("worker_wages").upsert(part);
        if (error) res.message = "انحفظ العمال، بس الأجور ما انحفظت: " + dbError(error);
      }
    }
    // الرصيد الافتتاحي للمواد كحركة استلام
    if (kind === "materials") {
      const moves = toInsert.filter((g) => Number(g.row.qty) > 0 && idOf.has(g.line)).map((g) => ({ material_id: idOf.get(g.line)!, kind: "receive", qty: g.row.qty, note: "رصيد افتتاحي (استيراد من Excel)" }));
      for (const part of chunks(moves)) {
        const { error } = await db.from("stock_moves").insert(part);
        if (error) res.message = "انضافت المواد، بس الأرصدة ما انسجلت: " + dbError(error);
      }
    }
    revalidatePath({ customers: "/sales/customers", suppliers: "/purchases/suppliers", workers: "/workers", materials: "/stock" }[kind] ?? "/");
  }
  res.ok = res.inserted + res.updated > 0;
  if (!res.message) res.message = res.ok ? "تم الاستيراد." : "ما انحفظ شي.";
  res.failed.sort((a, b) => a.line - b.line);
  res.failed = res.failed.slice(0, 200);
  return res;
}
