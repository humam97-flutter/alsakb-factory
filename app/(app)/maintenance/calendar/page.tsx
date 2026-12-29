import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { addDays, today } from "@/lib/labels";
import { hoursPerCalendarDay, type Usage } from "@/lib/machines";
import { planState } from "@/lib/maintenance";
import { supabase } from "@/lib/supabase/server";

type Ev = { kind: "plan" | "open" | "done"; text: string; href: string; tone: string; clash?: boolean };

const WEEK = ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];
const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
const dow = (d: string) => new Date(d + "T00:00:00Z").getUTCDay(); // 0 الأحد
const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const shift = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

// تقويم الصيانة: مواعيد الخطط الجاية، الأوامر المفتوحة والمنجزة، وتعارضها ويا شغل الإنتاج المخطط على نفس مركز العمل
export default async function CalendarPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const t = today();
  const ym = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : t.slice(0, 7);
  const first = ym + "-01";
  const last = monthEnd(ym);
  const db = await supabase();
  let mq = db.from("maintenance").select("id, no, day, stage, kind, description, machine_id").gte("day", first).lte("day", last);
  if (sp.machine) mq = mq.eq("machine_id", sp.machine);
  const [{ data: plans }, { data: machines }, { data: usage }, { data: maint }, { data: openOld }, { data: stages }, { data: st }] = await Promise.all([
    db.from("maintenance_plans").select("id, machine_id, task, every_days, every_hours, last_done, last_hours, next_due, duration_hours").eq("active", true),
    db.from("machines").select("id, code, name, hours_day, work_center_id"),
    db.from("machine_usage").select("*"),
    mq,
    db.from("maintenance").select("id, no, day, stage, kind, description, machine_id").neq("stage", "done").lt("day", first),
    db.from("work_order_stages").select("work_center_id, plan_start, plan_end").not("plan_start", "is", null).lte("plan_start", last).neq("status", "done"),
    db.from("settings").select("off_days").eq("id", 1).maybeSingle(),
  ]);
  const off = new Set<number>((st?.off_days as number[] | null) ?? [5]);
  const mById = new Map((machines ?? []).map((m) => [m.id, m]));
  const uById = new Map((usage ?? []).map((u) => [u.machine_id, u as Usage]));
  const label = (id: string) => {
    const m = mById.get(id);
    return m ? `${m.code}. ${m.name}` : "";
  };

  // شغل الإنتاج المخطط لكل مركز عمل بكل يوم
  const load = new Map<string, number>();
  for (const s of stages ?? []) {
    if (!s.work_center_id || !s.plan_start) continue;
    const end = s.plan_end && s.plan_end > s.plan_start ? s.plan_end : s.plan_start;
    for (let d = s.plan_start < first ? first : s.plan_start; d <= end && d <= last; d = addDays(d, 1)) {
      const k = `${s.work_center_id}|${d}`;
      load.set(k, (load.get(k) ?? 0) + 1);
    }
  }

  const ev = new Map<string, Ev[]>();
  const push = (d: string, e: Ev) => ev.set(d, [...(ev.get(d) ?? []), e]);

  for (const p of plans ?? []) {
    if (sp.machine && p.machine_id !== sp.machine) continue;
    const m = mById.get(p.machine_id);
    const u = uById.get(p.machine_id) ?? null;
    const s = planState(p, u, Number(m?.hours_day ?? 8), t);
    // الفاصل بالأيام: كل كذا يوم، أو تقديره من الساعات
    const stepH = p.every_hours ? Math.max(1, Math.ceil(Number(p.every_hours) / Math.max(0.5, hoursPerCalendarDay(u, Number(m?.hours_day ?? 8))))) : null;
    const step = Math.min(p.every_days ?? Infinity, stepH ?? Infinity);
    let d = s.due < t ? t : s.due; // المتأخرة تبين اليوم
    for (let i = 0; d <= last && i < 62; i++, d = addDays(d, step)) {
      if (d < first) continue;
      const clash = !!m?.work_center_id && (load.get(`${m.work_center_id}|${d}`) ?? 0) > 0;
      push(d, {
        kind: "plan",
        text: `${label(p.machine_id)}: ${p.task}${p.duration_hours ? ` (${Number(p.duration_hours)} س)` : ""}${i === 0 && s.due < t ? " — متأخرة" : ""}`,
        href: `/maintenance/plans/${p.id}`,
        tone: i === 0 && s.tone === "bad" ? "bad" : "info",
        clash,
      });
      if (!Number.isFinite(step)) break;
    }
  }
  for (const r of [...(maint ?? []), ...(ym === t.slice(0, 7) ? openOld ?? [] : [])]) {
    const done = r.stage === "done";
    const day = !done && r.day < first ? t : r.day;
    push(day, {
      kind: done ? "done" : "open",
      text: `#${r.no} ${label(r.machine_id)}${r.description ? `: ${r.description}` : ""}`,
      href: `/maintenance/${r.id}`,
      tone: done ? "ok" : r.kind === "breakdown" ? "bad" : "warn",
    });
  }

  // خلايا الشهر تبدي من السبت
  const lead = (dow(first) + 1) % 7;
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = first; d <= last; d = addDays(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const [yy, mm] = ym.split("-").map(Number);
  const q = (month: string) => `?month=${month}${sp.machine ? `&machine=${sp.machine}` : ""}`;
  const sorted = [...(machines ?? [])].sort((a, b) => Number(a.code) - Number(b.code));
  const clashes = [...ev.values()].flat().filter((e) => e.clash).length;

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <div className="row">
          <Link className="btn ghost sm" href={q(shift(ym, -1))} aria-label="الشهر السابق">→</Link>
          <h2 style={{ margin: 0 }}>{MONTHS[mm - 1]} {yy}</h2>
          <Link className="btn ghost sm" href={q(shift(ym, 1))} aria-label="الشهر الجاي">←</Link>
          {ym !== t.slice(0, 7) && <Link className="btn ghost sm" href={q(t.slice(0, 7))}>هذا الشهر</Link>}
        </div>
        <form method="get" className="row">
          <input type="hidden" name="month" value={ym} />
          <select name="machine" defaultValue={sp.machine ?? ""} aria-label="الماكنة" style={{ width: 180 }}>
            <option value="">كل المكائن</option>
            {sorted.map((m) => <option key={m.id} value={m.id}>{m.code}. {m.name}</option>)}
          </select>
          <button className="btn ghost" type="submit">عرض</button>
        </form>
      </div>
      <div className="legend" style={{ marginBottom: 10 }}>
        <span><i style={{ background: "var(--info)" }} />صيانة دورية مخططة</span>
        <span><i style={{ background: "var(--bad)" }} />عطل مفتوح أو خطة متأخرة</span>
        <span><i style={{ background: "var(--ok)" }} />منجزة</span>
        <span><i style={{ background: "var(--warn)" }} />⚠ بنفس اليوم إنتاج مخطط على مركز عمل الماكنة</span>
      </div>
      {clashes > 0 && <div className="alert" style={{ background: "var(--warn-bg)", color: "var(--warn)" }}>⚠ {clashes} موعد صيانة يتعارض ويا شغل إنتاج مخطط. فكر تأجلها ليوم عطلة أو يوم فارغ.</div>}
      <div className="mcal">
        {WEEK.map((w) => <div key={w} className="mcal-h">{w}</div>)}
        {cells.map((d, i) =>
          d ? (
            <div key={d} className={`mcal-d${d === t ? " today" : ""}${off.has(dow(d)) ? " off" : ""}`}>
              <span className="mcal-n num">{Number(d.slice(8))}</span>
              {(ev.get(d) ?? []).map((e, k) => (
                <Link key={k} href={e.href} className={`mcal-e tone-${e.tone}${e.kind === "done" ? " done" : ""}`} title={e.text}>
                  {e.clash ? "⚠ " : ""}{e.text}
                </Link>
              ))}
            </div>
          ) : (
            <div key={"x" + i} className="mcal-d blank" />
          ),
        )}
      </div>
    </>
  );
}
