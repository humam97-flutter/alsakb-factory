// أنواع البيانات اللي تنستورد من Excel: الأعمدة، أسماؤها المحتملة بالملف، والتحقق
// نفس الملف يشتغل بالمتصفح (المعاينة) وبالسيرفر (الحفظ)
import type { Role } from "./auth";

export type ColType = "text" | "number" | "date" | "currency";
export type Col = { key: string; label: string; type?: ColType; required?: boolean; aliases: string[]; hint?: string; finance?: boolean };
export type Kind = "customers" | "suppliers" | "workers" | "materials" | "plates";
export type Spec = { kind: Kind; label: string; table: string; nameKey?: string; cols: Col[]; who: (r: Role) => boolean; note: string };

const fin = (r: Role) => r === "manager" || r === "accountant";
const prod = (r: Role) => r === "manager" || r === "production";
const stock = (r: Role) => r === "manager" || r === "storekeeper";

const PHONE: Col = { key: "phone", label: "الهاتف", aliases: ["هاتف", "رقم الهاتف", "موبايل", "تلفون", "phone", "mobile", "tel"] };
const ADDRESS: Col = { key: "address", label: "العنوان", aliases: ["عنوان", "المنطقة", "address", "city"] };
const NOTES: Col = { key: "notes", label: "ملاحظات", aliases: ["ملاحظة", "notes", "note", "remarks"] };

export const SPECS: Record<Kind, Spec> = {
  customers: {
    kind: "customers", label: "الزبائن", table: "customers", nameKey: "name", who: fin,
    note: "الزبون الموجود بنفس الاسم ينحدّث بدل ما يتكرر.",
    cols: [{ key: "name", label: "اسم الزبون", required: true, aliases: ["الاسم", "اسم", "الزبون", "العميل", "اسم العميل", "الشركة", "name", "customer", "client"] }, PHONE, ADDRESS, NOTES],
  },
  suppliers: {
    kind: "suppliers", label: "الموردين", table: "suppliers", nameKey: "name", who: (r) => fin(r) || stock(r),
    note: "المورد الموجود بنفس الاسم ينحدّث بدل ما يتكرر.",
    cols: [
      { key: "name", label: "اسم المورد", required: true, aliases: ["الاسم", "اسم", "المورد", "الشركة", "name", "supplier", "vendor"] },
      PHONE, ADDRESS,
      { key: "supplies", label: "شنو يجهّز", aliases: ["يجهز", "المواد", "التخصص", "supplies", "items"] },
      NOTES,
    ],
  },
  workers: {
    kind: "workers", label: "العمال", table: "workers", nameKey: "full_name", who: (r) => prod(r) || fin(r),
    note: "العامل الموجود بنفس الاسم ينحدّث. الأجر اليومي يدخل بس إذا انت مدير أو محاسب.",
    cols: [
      { key: "full_name", label: "اسم العامل", required: true, aliases: ["الاسم", "اسم", "الاسم الكامل", "العامل", "اسم العامل", "name", "full name", "worker"] },
      { key: "job", label: "العمل", aliases: ["المهنة", "الوظيفة", "الاختصاص", "القسم", "job", "title", "position"], hint: "مثل لحام، قصاص، مجمّع، صباغ" },
      PHONE,
      { key: "welder_stamp", label: "رمز اللحام", aliases: ["الرمز", "رمز", "ستامب", "stamp", "welder id"] },
      { key: "leave_days", label: "رصيد الإجازات السنوي", type: "number", aliases: ["الإجازات", "الاجازات", "رصيد الاجازات", "leave", "leave days"] },
      { key: "daily_wage", label: "الأجر اليومي", type: "number", finance: true, aliases: ["الأجر", "الاجر", "اليومية", "الأجر اليومي", "الراتب اليومي", "wage", "daily wage"] },
      { key: "currency", label: "العملة", type: "currency", finance: true, aliases: ["عملة", "currency"], hint: "دينار أو دولار" },
      NOTES,
    ],
  },
  materials: {
    kind: "materials", label: "مواد المخزن", table: "materials", nameKey: "name", who: stock,
    note: "الكمية تنسجل كرصيد افتتاحي (حركة استلام). المادة الموجودة بنفس الاسم ما تتكرر، وكميتها ما تتغير؛ للتصحيح استعمل الجرد.",
    cols: [
      { key: "name", label: "اسم المادة", required: true, aliases: ["الاسم", "اسم", "المادة", "الصنف", "البيان", "الوصف", "name", "item", "material", "description"] },
      { key: "kind", label: "النوع", aliases: ["الفئة", "المجموعة", "التصنيف", "kind", "type", "category"], hint: "صاج، أنابيب، أقطاب، صبغ..." },
      { key: "grade", label: "الدرجة", aliases: ["الدرجة", "المواصفة", "grade"] },
      { key: "spec", label: "القياس", aliases: ["القياس", "الحجم", "المقاس", "size", "spec", "dimensions"] },
      { key: "unit", label: "الوحدة", aliases: ["وحدة", "unit", "uom"], hint: "قطعة، كغم، متر، لتر" },
      { key: "qty", label: "الكمية الحالية", type: "number", aliases: ["الكمية", "الرصيد", "العدد", "qty", "quantity", "balance", "stock"] },
      { key: "min_qty", label: "حد إعادة الطلب", type: "number", aliases: ["الحد الأدنى", "الحد الادنى", "اقل كمية", "min", "min qty", "reorder"] },
      { key: "unit_price", label: "سعر الوحدة", type: "number", aliases: ["السعر", "سعر", "الكلفة", "price", "unit price", "cost"] },
      { key: "currency", label: "العملة", type: "currency", aliases: ["عملة", "currency"], hint: "دينار أو دولار" },
      { key: "location", label: "المكان", aliases: ["الموقع", "المخزن", "الرف", "location", "bin"] },
      NOTES,
    ],
  },
  plates: {
    kind: "plates", label: "ألواح الحديد", table: "plates", who: (r) => stock(r) || prod(r),
    note: "كل سطر ينضاف كألواح جديدة بالعدد المكتوب، حتى لو مشابهة للموجود.",
    cols: [
      { key: "grade", label: "النوع", required: true, aliases: ["الدرجة", "المادة", "نوع الصاج", "grade", "material"], hint: "A36، A516 Gr70، SS304" },
      { key: "thickness", label: "السمك (ملم)", type: "number", required: true, aliases: ["السمك", "سمك", "thickness", "thk", "t"] },
      { key: "length_mm", label: "الطول (ملم)", type: "number", required: true, aliases: ["الطول", "طول", "length", "l"] },
      { key: "width_mm", label: "العرض (ملم)", type: "number", required: true, aliases: ["العرض", "عرض", "width", "w"] },
      { key: "count", label: "العدد", type: "number", aliases: ["العدد", "الكمية", "عدد الألواح", "عدد الالواح", "qty", "count", "pcs"] },
      { key: "heat_no", label: "رقم الصبة", aliases: ["رقم الصب", "الصبة", "heat", "heat no", "heat number"] },
      { key: "cert_no", label: "رقم الشهادة", aliases: ["الشهادة", "شهادة", "mtc", "cert", "certificate"] },
      { key: "price_kg", label: "سعر الكغم (دينار)", type: "number", aliases: ["سعر الكغم", "السعر", "سعر", "price", "price/kg"] },
      { key: "location", label: "المكان", aliases: ["الموقع", "المخزن", "location"] },
      { key: "received_on", label: "تاريخ الاستلام", type: "date", aliases: ["التاريخ", "تاريخ", "date", "received"] },
      NOTES,
    ],
  },
};

const norm = (s: string) => s.toLowerCase().replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// ربط أعمدة الملف بأعمدة النظام حسب العنوان
export function autoMap(spec: Spec, headers: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  const used = new Set<number>();
  const hs = headers.map(norm);
  for (const c of spec.cols) {
    const names = [c.label, ...c.aliases].map(norm);
    let i = hs.findIndex((h, j) => !used.has(j) && names.includes(h));
    if (i < 0) i = hs.findIndex((h, j) => !used.has(j) && h && names.some((n) => n.length > 2 && (h.includes(n) || n.includes(h))));
    if (i >= 0) { out[c.key] = i; used.add(i); }
  }
  return out;
}

const toNum = (v: string) => {
  const s = v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,،٬\s]/g, "").replace("٫", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
const toDate = (v: string) => {
  if (!v) return null;
  const n = Number(v);
  if (Number.isFinite(n) && n > 20000 && n < 80000) return new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10);
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(v) ?? null;
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const d = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(v);
  if (d) return `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}`;
  return "bad";
};
const toCur = (v: string) => (!v ? null : /usd|\$|دولار/i.test(v) ? "USD" : /iqd|دينار|د\.ع/i.test(v) ? "IQD" : "bad");

export type Row = Record<string, string | number | null>;
export type Checked = { row: Row; errors: string[] };

// يحوّل سطر من الملف لسطر جاهز للحفظ، ويرجع الأخطاء بالعربي
export function checkRow(spec: Spec, cells: Record<string, string>, canFinance: boolean): Checked {
  const row: Row = {};
  const errors: string[] = [];
  for (const c of spec.cols) {
    if (c.finance && !canFinance) continue;
    const raw = String(cells[c.key] ?? "").trim().slice(0, 500);
    let v: string | number | null = raw || null;
    if (c.type === "number" && raw) {
      const n = toNum(raw);
      if (n === null) v = null;
      else if (Number.isNaN(n) || n < 0) { errors.push(`${c.label}: «${raw}» مو رقم`); v = null; }
      else v = n;
    } else if (c.type === "date" && raw) {
      const d = toDate(raw);
      if (d === "bad") { errors.push(`${c.label}: «${raw}» مو تاريخ (اكتبه 2026-01-31)`); v = null; } else v = d;
    } else if (c.type === "currency") {
      const cu = toCur(raw);
      if (cu === "bad") { errors.push(`${c.label}: «${raw}» (دينار أو دولار)`); v = null; } else v = cu;
    }
    // Excel يشيل الصفر من أول رقم الموبايل إذا الخلية رقم
    if (c.key === "phone" && typeof v === "string" && /^7\d{9}$/.test(v)) v = "0" + v;
    if (c.required && (v === null || v === "") && !(raw && errors.length)) errors.push(`${c.label} فارغ`);
    row[c.key] = v;
  }
  if (spec.kind === "plates") {
    for (const k of ["thickness", "length_mm", "width_mm"]) if (row[k] !== null && Number(row[k]) <= 0) errors.push(`${spec.cols.find((c) => c.key === k)!.label} لازم أكبر من صفر`);
    const n = row.count === null ? 1 : Number(row.count);
    if (!Number.isInteger(n) || n < 1 || n > 500) errors.push("العدد لازم عدد صحيح من 1 إلى 500");
    // اللوح يتسجل بالطول الأكبر
    if (Number(row.width_mm) > Number(row.length_mm)) [row.length_mm, row.width_mm] = [row.width_mm, row.length_mm];
  }
  return { row, errors };
}

// قالب CSV فارغ بعناوين الأعمدة (Excel يفتحه مباشرة)
export function templateCsv(spec: Spec, canFinance: boolean) {
  const cols = spec.cols.filter((c) => !c.finance || canFinance);
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return "﻿" + cols.map((c) => q(c.label)).join(",") + "\r\n";
}
