"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOr0, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

export async function saveMaterial(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/stock/${id}` : "/stock/new";
  const name = str(form, "name");
  if (!name) fail(back, "اكتب اسم المادة.");
  const row = {
    name,
    kind: str(form, "kind"),
    grade: str(form, "grade"),
    spec: str(form, "spec"),
    unit: str(form, "unit") ?? "قطعة",
    min_qty: numOrNull(form, "min_qty"),
    reorder_qty: numOrNull(form, "reorder_qty"),
    unit_price: numOr0(form, "unit_price"),
    currency: str(form, "currency") ?? "IQD",
    location: str(form, "location"),
    notes: str(form, "notes"),
    ...(str(form, "store_id") ? { store_id: str(form, "store_id") } : {}),
  };
  if (id) {
    const { error } = await db.from("materials").update(row).eq("id", id);
    if (error) fail(back, dbError(error));
  } else {
    const { data, error } = await db.from("materials").insert(row).select("id").single();
    if (error) fail(back, dbError(error));
    // الرصيد الافتتاحي يُسجل كحركة استلام حتى يبقى تاريخ المخزن كاملاً
    const opening = numOr0(form, "opening_qty");
    if (opening > 0) {
      await db.from("stock_moves").insert({ material_id: data.id, kind: "receive", qty: opening, note: "رصيد افتتاحي" });
    }
  }
  revalidatePath("/stock");
  redirect("/stock");
}

export async function deleteMaterial(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  if (form.get("confirm") !== "yes") fail(`/stock/${id}`, "علّم مربع التأكيد قبل الحذف.");
  const { error } = await db.from("materials").delete().eq("id", id);
  if (error) fail(`/stock/${id}`, error.code === "23503" ? "لا يمكن حذف مادة لها حركات مخزن." : dbError(error));
  revalidatePath("/stock");
  redirect("/stock");
}

export async function saveMove(form: FormData) {
  const db = await supabase();
  const kind = str(form, "kind") ?? "issue";
  const material_id = str(form, "material_id");
  let qty = numOrNull(form, "qty");
  const back = `/stock/move?kind=${kind}`;
  if (!material_id || !qty) fail(back, "اختر المادة واكتب الكمية.");
  // التسوية: الكمية المكتوبة هي الرصيد الفعلي بعد الجرد
  if (kind === "adjust") {
    const { data: m } = await db.from("materials").select("qty").eq("id", material_id).single();
    qty = qty - Number(m?.qty ?? 0);
    if (qty === 0) fail(back, "الرصيد مطابق، لا حاجة لتسوية.");
  } else if (qty <= 0) fail(back, "الكمية لازم تكون أكبر من صفر.");
  const order_id = kind === "issue" ? str(form, "order_id") : null;
  const { error } = await db.from("stock_moves").insert({
    material_id,
    kind,
    qty,
    order_id,
    unit_price: numOr0(form, "unit_price"),
    day: str(form, "day") ?? undefined,
    note: str(form, "note"),
  });
  if (error) fail(back, dbError(error));
  revalidatePath("/stock");
  if (order_id) redirect(`/orders/${order_id}`);
  redirect("/stock?ok=" + encodeURIComponent("تم تسجيل الحركة."));
}

export async function deleteMove(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("stock_moves").delete().eq("id", str(form, "id")!);
  if (error) fail("/stock", dbError(error));
  revalidatePath("/stock");
  redirect("/stock?ok=" + encodeURIComponent("حُذفت الحركة وأُعيدت الكمية."));
}

// ---------- السندات ----------
// lines = JSON [{material_id, qty, unit_price?}]
export async function saveVoucher(form: FormData) {
  const db = await supabase();
  const kind = str(form, "kind") ?? "issue";
  const back = kind === "count" ? "/stock/count" : `/stock/vouchers/new?kind=${kind}`;
  let lines: { material_id: string; qty: number; unit_price?: number | null }[] = [];
  try {
    lines = JSON.parse(str(form, "lines") ?? "[]");
  } catch {
    fail(back, "بيانات البنود غير صالحة.");
  }
  lines = lines.filter((l) => l.material_id && Number.isFinite(Number(l.qty)) && (kind === "count" || Number(l.qty) > 0));
  if (!lines.length) fail(back, kind === "count" ? "ما كتبت أي عد." : "ضيف مادة وحدة على الأقل.");
  const { data, error } = await db.rpc("create_stock_voucher", {
    p_kind: kind,
    p_day: str(form, "day"),
    p_order: str(form, "order_id"),
    p_supplier: str(form, "supplier_id"),
    p_person: str(form, "person"),
    p_note: str(form, "note"),
    p_lines: lines,
  });
  if (error) fail(back, dbError(error));
  const store = str(form, "store_id");
  if (store) await db.from("stock_vouchers").update({ store_id: store }).eq("id", data);
  revalidatePath("/stock");
  const order = str(form, "order_id");
  if (order) revalidatePath(`/orders/${order}`);
  redirect(`/stock/vouchers/${data}?ok=` + encodeURIComponent(kind === "count" ? "انسجل الجرد." : "انسجل السند."));
}

export async function deleteVoucher(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  if (form.get("confirm") !== "yes") fail(`/stock/vouchers/${id}`, "علّم مربع التأكيد قبل الحذف.");
  const { error } = await db.from("stock_vouchers").delete().eq("id", id);
  if (error) fail(`/stock/vouchers/${id}`, dbError(error));
  revalidatePath("/stock");
  redirect("/stock/vouchers?ok=" + encodeURIComponent("انحذف السند ورجعت الكميات."));
}

// النواقص ← طلبات شراء (للمواد اللي ما عليها طلب مفتوح)
export async function requestShortages(form: FormData) {
  const db = await supabase();
  const back = str(form, "back") === "/stock/reorder" ? "/stock/reorder" : "/stock/report";
  const ids = form.getAll("material_id").map(String);
  if (!ids.length) fail(back, "اختر مادة وحدة على الأقل.");
  const [{ data: mats }, { data: openReqs }] = await Promise.all([
    db.from("materials").select("id, name, spec, unit, qty, min_qty, reorder_qty").in("id", ids),
    db.from("purchase_requests").select("material_id").in("status", ["pending", "approved"]).in("material_id", ids),
  ]);
  const has = new Set((openReqs ?? []).map((r) => r.material_id));
  const rows = (mats ?? [])
    .filter((m) => !has.has(m.id))
    .map((m) => ({
      material_id: m.id,
      description: [m.name, m.spec].filter(Boolean).join(" "),
      // الكمية: المقترحة من صفحة إعادة الطلب، أو كمية الطلب للمادة، أو لحد ضعف حد الطلب
      qty: numOrNull(form, `qty_${m.id}`) || Number(m.reorder_qty) || Math.max(Number(m.min_qty ?? 0) * 2 - Number(m.qty), 1),
      unit: m.unit,
      note: back === "/stock/reorder" ? "من صفحة إعادة الطلب" : "من تقرير النواقص",
    }));
  if (!rows.length) fail(back, "كل المواد المختارة عليها طلب شراء مفتوح.");
  const { error } = await db.from("purchase_requests").insert(rows);
  if (error) fail(back, dbError(error));
  revalidatePath("/purchases/requests");
  redirect(back + "?ok=" + encodeURIComponent(`انرفع ${rows.length} طلب شراء.`));
}
