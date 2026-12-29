import { addDays, type Tone } from "./labels";
import { hoursPerCalendarDay, type Usage } from "./machines";

type Opt = { label: string; tone: Tone };

// مراحل أمر عمل الصيانة بالترتيب
export const MAINT_STAGE: Record<string, Opt> = {
  reported: { label: "بلاغ جديد", tone: "bad" },
  diagnosing: { label: "قيد الفحص", tone: "warn" },
  waiting_parts: { label: "ينتظر قطعة", tone: "warn" },
  repairing: { label: "قيد التصليح", tone: "warn" },
  testing: { label: "تجربة وتسليم", tone: "info" },
  done: { label: "منجزة", tone: "ok" },
};
export const STAGE_ORDER = Object.keys(MAINT_STAGE);

export const MAINT_PRIORITY: Record<string, Opt> = {
  urgent: { label: "عاجل: الماكنة واكفة", tone: "bad" },
  high: { label: "مهم", tone: "warn" },
  normal: { label: "عادي", tone: "mut" },
  low: { label: "يتأجل", tone: "mut" },
};
export const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

const n = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

export type PlanRow = {
  every_days: number | null;
  every_hours: number | string | null;
  last_done: string | null;
  last_hours: number | string | null;
  next_due: string;
};
export type PlanState = {
  due: string;              // الموعد (التاريخ، أو تقديره من الساعات)
  leftDays: number;
  leftHours: number | null; // الساعات الباقية إذا الخطة بالساعات
  tone: Tone;
  label: string;
  byHours: boolean;         // الموعد جاي من الساعات مو من الأيام
};

// موعد الخطة الجاي: الأقرب بين «كل كذا يوم» و«كل كذا ساعة» حسب عداد الماكنة هسه
export function planState(p: PlanRow, usage: Usage | null, hoursDay: number, today: string): PlanState {
  const perDay = hoursPerCalendarDay(usage, hoursDay);
  const meter = usage ? Number(usage.hours_total) : null;
  const everyH = n(p.every_hours);
  let dueD: string | null = p.every_days ? (p.last_done ? addDays(p.last_done, p.every_days) : p.next_due) : null;
  let leftHours: number | null = null;
  let dueH: string | null = null;
  if (everyH) {
    const lastH = n(p.last_hours);
    if (lastH !== null && meter !== null) {
      leftHours = lastH + everyH - meter;
      dueH = addDays(today, perDay > 0 ? Math.floor(leftHours / perDay) : 0);
    } else dueH = p.next_due;
  }
  if (!dueD && !dueH) dueD = p.next_due;
  const byHours = !!dueH && (!dueD || dueH < dueD);
  const due = byHours ? dueH! : dueD!;
  const leftDays = daysBetween(today, due);
  let tone: Tone = "ok";
  let label = "بوقتها";
  if (leftDays <= 0 || (leftHours !== null && leftHours <= 0)) [tone, label] = ["bad", "حان"];
  else if (leftDays <= 7 || (leftHours !== null && everyH && leftHours <= everyH * 0.1)) [tone, label] = ["warn", "قريب"];
  return { due, leftDays, leftHours, tone, label, byHours };
}

export function planEvery(p: { every_days: number | null; every_hours: number | string | null }) {
  const a: string[] = [];
  if (p.every_days) a.push(`${p.every_days} يوم`);
  if (n(p.every_hours)) a.push(`${Math.round(Number(p.every_hours)).toLocaleString("en-US")} ساعة`);
  return a.join(" أو ");
}

// المدة بالساعات بين وقتين
export const hoursBetween = (a: string | null, b: string | null) =>
  a && b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 3600000) : null;

// وقت التصليح لعطل: الساعات المكتوبة للتوقف، وإلا من البلاغ لحد الإنجاز
export function repairHours(r: { downtime_hours: number | string | null; reported_at: string | null; finished_at: string | null }) {
  const d = n(r.downtime_hours);
  if (d !== null) return d;
  return hoursBetween(r.reported_at, r.finished_at);
}

export function fmtDuration(h: number | null) {
  if (h === null || !Number.isFinite(h)) return "—";
  if (h < 1) return `${Math.round(h * 60)} دقيقة`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} ساعة`;
  return `${(h / 24).toFixed(1)} يوم`;
}
