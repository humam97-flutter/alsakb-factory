// أوامر العمل المحترفة: مؤقت الوقت، أسباب التوقف، قائمة الفحص، وجاهزية الأمر للتنفيذ

import type { Opt } from "./labels";

export const LOG_KIND: Record<string, Opt> = {
  work: { label: "شغل", tone: "ok" },
  setup: { label: "تهيئة", tone: "info" },
  down: { label: "توقف", tone: "bad" },
};

// أسباب التوقف الشائعة بالورشة (مثل Downtime reasons بـ Odoo و ProShop)
export const DOWN_REASONS = [
  "انتظار مواد",
  "عطل ماكنة",
  "انتظار رافعة",
  "انتظار خريطة أو تعديل",
  "انتظار فحص أو مفتش",
  "انقطاع كهرباء",
  "نقص غاز أو سلك لحام",
  "إعادة شغل (Rework)",
  "أخرى",
];

export type Check = { t: string; ok: boolean };
export const checklistOf = (v: unknown): Check[] =>
  Array.isArray(v) ? v.filter((c) => c && typeof c.t === "string").map((c) => ({ t: String(c.t), ok: !!c.ok })) : [];
export const linesToChecklist = (text: string | null, old: Check[] = []): Check[] =>
  (text ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((t) => ({ t, ok: old.find((o) => o.t === t)?.ok ?? false }));

export const fmtMin = (m: number | null | undefined) => {
  const n = Math.round(Number(m ?? 0));
  if (n < 60) return `${n} د`;
  const h = Math.floor(n / 60);
  const r = n % 60;
  return r ? `${h} س ${r} د` : `${h} س`;
};

export type Bom = { qty_plan: number; issued: number; on_hand: number; material_id: string | null };
export const bomShort = (b: Bom) => Math.max(0, Number(b.qty_plan) - Number(b.issued) - Number(b.on_hand));

// جاهزية الأمر قبل الإطلاق للورشة (مثل "Ready to start" بـ Odoo)
export type Ready = { label: string; ok: boolean; hint?: string; href?: string };
export function readiness(o: { id: string; due_date: string | null }, stages: { plan_start: string | null; work_center_id: string | null }[], bom: Bom[], files: number, drawings: number): Ready[] {
  const missing = bom.filter((b) => !b.material_id || bomShort(b) > 0).length;
  return [
    { label: "المراحل موجودة", ok: stages.length > 0, hint: "طبّق مسار تصنيع أو أضف مراحل" },
    { label: "المراحل مخططة بتواريخ", ok: stages.length > 0 && stages.every((s) => s.plan_start), hint: "خطة الإنتاج ← تخطيط تلقائي", href: `/production/plan/${o.id}` },
    { label: "موعد التسليم مسجل", ok: !!o.due_date, hint: "من «تعديل»", href: `/orders/${o.id}/edit` },
    { label: "قائمة المواد مسجلة", ok: bom.length > 0, hint: "أضف المواد المطلوبة تحت" },
    { label: "المواد متوفرة", ok: bom.length > 0 && missing === 0, hint: missing ? `${missing} مادة ناقصة: اطلبها` : undefined, href: missing ? `/stock/requests/new?order=${o.id}` : undefined },
    { label: "الخرائط أو المرفقات", ok: files + drawings > 0, hint: "ارفع خريطة الزبون" },
  ];
}
