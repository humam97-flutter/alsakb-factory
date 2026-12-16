import { addDays, type Tone } from "./labels";

// تقدير عمر القطعة وموعد تبديلها القادم من سجل تبديلاتها وساعات شغل الماكنة

export type Usage = { hours_total: number; days_total: number; hours_30: number; days_30: number; last_day: string | null };
export type PartRow = {
  id: string;
  life_hours: number | string | null;
  life_days: number | null;
  installed_on: string | null;
  installed_hours: number | string | null;
};
export type ChangeRow = { part_id: string; day: string; hours_at: number | string | null };

export type PartLife = {
  lifeH: number | null;     // العمر المتوقع بالساعات
  lifeD: number | null;     // أو بالأيام
  source: "manual" | "history" | null;
  changes: number;          // كم مرة تبدلت
  usedH: number | null;     // ساعات شغلها من آخر تركيب
  usedD: number | null;     // أيام من آخر تركيب
  pct: number | null;       // نسبة الاستهلاك من العمر
  leftDays: number | null;  // الأيام الباقية للتبديل (تقدير)
  due: string | null;       // تاريخ التبديل المتوقع
  tone: Tone;
  label: string;
};

const n = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

// ساعات الشغل لكل يوم تقويمي: من آخر 30 يوم، وإذا ماكو سجل من الساعات المعتادة (26 يوم شغل بالشهر)
export function hoursPerCalendarDay(u: Usage | null, hoursDay: number) {
  if (u && u.days_30 > 0) return Number(u.hours_30) / 30;
  return (hoursDay * 26) / 30;
}

export function partLife(p: PartRow, history: ChangeRow[], meter: number, perDay: number, today: string): PartLife {
  const h = history.filter((c) => c.part_id === p.id).sort((a, b) => a.day.localeCompare(b.day));
  // الفترات بين كل تبديلين متتاليين
  const gapsH: number[] = [];
  const gapsD: number[] = [];
  for (let i = 1; i < h.length; i++) {
    const a = n(h[i - 1].hours_at);
    const b = n(h[i].hours_at);
    if (a !== null && b !== null && b > a) gapsH.push(b - a);
    const d = daysBetween(h[i - 1].day, h[i].day);
    if (d > 0) gapsD.push(d);
  }
  const manualH = n(p.life_hours);
  const manualD = p.life_days ?? null;
  const lifeH = manualH ?? avg(gapsH);
  const lifeD = manualD ?? (lifeH === null ? avg(gapsD) : null);
  const source = manualH !== null || manualD !== null ? "manual" : lifeH !== null || lifeD !== null ? "history" : null;

  const instH = n(p.installed_hours);
  const usedD = p.installed_on ? Math.max(0, daysBetween(p.installed_on, today)) : null;
  // إذا ما انكتب العداد يوم التركيب نقدّر الساعات من الأيام
  const usedH = instH !== null ? Math.max(0, meter - instH) : usedD !== null ? usedD * perDay : null;

  const left: number[] = [];
  const pcts: number[] = [];
  if (lifeH && usedH !== null) {
    pcts.push(usedH / lifeH);
    left.push(perDay > 0 ? (lifeH - usedH) / perDay : Infinity);
  }
  if (lifeD && usedD !== null) {
    pcts.push(usedD / lifeD);
    left.push(lifeD - usedD);
  }
  const leftDays = left.length ? Math.floor(Math.min(...left)) : null;
  const pct = pcts.length ? Math.max(...pcts) : null;
  const due = leftDays !== null && Number.isFinite(leftDays) ? addDays(today, leftDays) : null;

  let tone: Tone = "mut";
  let label = source ? "ما ندري متى تركبت" : "ما بيه عمر محدد";
  if (leftDays !== null) {
    if (leftDays <= 0) [tone, label] = ["bad", "حان التبديل"];
    else if (leftDays <= 14 || (pct ?? 0) >= 0.9) [tone, label] = ["warn", "قريب"];
    else [tone, label] = ["ok", "سليمة"];
  }
  return { lifeH, lifeD, source, changes: h.length, usedH, usedD, pct, leftDays, due, tone, label };
}

export function fmtHours(v: number | null) {
  if (v === null || !Number.isFinite(v)) return "—";
  return Math.round(v).toLocaleString("en-US") + " س";
}
