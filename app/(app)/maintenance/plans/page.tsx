import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { today } from "@/lib/labels";
import type { Usage } from "@/lib/machines";
import { planEvery, planState } from "@/lib/maintenance";
import { supabase } from "@/lib/supabase/server";
import { donePlan, startPlan, togglePlans } from "../actions";
import { PlanForm } from "./plan-form";

// الصيانة الدورية: بالأيام أو بساعات الشغل، ولكل خطة قائمة فحص وقطع غيار
export default async function PlansPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const edit = can.production(me.role);
  const db = await supabase();
  const t = today();
  const [{ data: plans }, { data: machines }, { data: usage }, { data: workers }, { data: vendors }, { data: pparts }] = await Promise.all([
    db.from("maintenance_plans").select("*, tech:workers(full_name), vendor:suppliers(name)").order("next_due"),
    db.from("machines").select("id, code, name, hours_day"),
    db.from("machine_usage").select("*"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
    db.from("suppliers").select("id, name").order("name"),
    db.from("maintenance_plan_parts").select("plan_id"),
  ]);
  const mById = new Map((machines ?? []).map((m) => [m.id, m]));
  const uById = new Map((usage ?? []).map((u) => [u.machine_id, u as Usage]));
  const partsCount = new Map<string, number>();
  for (const p of pparts ?? []) partsCount.set(p.plan_id, (partsCount.get(p.plan_id) ?? 0) + 1);
  const sortedMachines = [...(machines ?? [])].sort((a, b) => Number(a.code) - Number(b.code));
  let rows = (plans ?? []).map((p) => {
    const m = mById.get(p.machine_id);
    return { p, m, s: planState(p, uById.get(p.machine_id) ?? null, Number(m?.hours_day ?? 8), t) };
  });
  if (sp.machine) rows = rows.filter((x) => x.p.machine_id === sp.machine);
  const active = rows.filter((x) => x.p.active).sort((a, b) => a.s.leftDays - b.s.leftDays);
  const stopped = rows.filter((x) => !x.p.active);

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>الصيانة الدورية</h2>
        <form method="get" className="row">
          <select name="machine" defaultValue={sp.machine ?? ""} aria-label="الماكنة" style={{ width: 180 }}>
            <option value="">كل المكائن</option>
            {sortedMachines.map((m) => <option key={m.id} value={m.id}>{m.code}. {m.name}</option>)}
          </select>
          <button className="btn ghost" type="submit">عرض</button>
        </form>
      </div>
      {active.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>الماكنة</th><th>الشغلة</th><th>كل</th><th>آخر مرة</th><th>الموعد</th><th>الفني</th><th></th></tr></thead>
            <tbody>
              {active.map(({ p, m, s }) => {
                const who = (p.tech as { full_name: string } | null)?.full_name ?? (p.vendor as { name: string } | null)?.name;
                return (
                  <tr key={p.id}>
                    <td>{m?.code}. {m?.name}</td>
                    <td style={{ whiteSpace: "normal" }}>
                      <Link href={`/maintenance/plans/${p.id}`}>{p.task}</Link>
                      <div className="meta">
                        {p.checklist?.length ? `${p.checklist.length} بند فحص` : ""}
                        {p.checklist?.length && partsCount.get(p.id) ? " · " : ""}
                        {partsCount.get(p.id) ? `${partsCount.get(p.id)} قطعة` : ""}
                      </div>
                    </td>
                    <td className="num">{planEvery(p)}</td>
                    <td className="num">{p.last_done ?? "—"}{p.last_hours !== null && p.every_hours ? <div className="meta">{Math.round(Number(p.last_hours))} س</div> : null}</td>
                    <td className={`num ${s.tone === "ok" ? "" : "tone-" + s.tone}`}>
                      {s.due}{s.tone === "bad" ? " (حان)" : ""}
                      {s.leftHours !== null && <div className="meta">{s.leftHours > 0 ? `باقي ${Math.round(s.leftHours)} ساعة` : `فاتت ${Math.round(-s.leftHours)} ساعة`}</div>}
                    </td>
                    <td>{who ?? "—"}</td>
                    <td>
                      {edit && (
                        <div className="row" style={{ gap: 4 }}>
                          <form action={startPlan}>
                            <input type="hidden" name="id" value={p.id} />
                            <button className="btn ghost sm" type="submit" title="يفتح أمر صيانة بقائمة الفحص ويصرف القطع">ابدأ</button>
                          </form>
                          <form action={donePlan} className="row" style={{ gap: 4 }}>
                            <input type="hidden" name="id" value={p.id} />
                            <input name="cost" type="number" step="any" placeholder="الكلفة" aria-label="الكلفة" style={{ width: 90 }} />
                            <button className="btn ghost sm" type="submit" title="يسجلها منجزة هسه">انجزت</button>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ما بيه خطط صيانة دورية. ضيف لكل ماكنة شغلاتها: تبديل زيت كل 500 ساعة، تنظيف عدسة كل 7 أيام...</div>
      )}
      <p className="meta">«ابدأ» يفتح أمر صيانة للفني بقائمة الفحص ويصرف قطع الخطة من المخزن، ولمن يخلص الموعد الجاي ينحسب وحده. «انجزت» يسجلها منجزة هسه.</p>

      {stopped.length > 0 && (
        <>
          <h3 className="sec">خطط موقفة</h3>
          <form action={togglePlans} className="panel">
            <input type="hidden" name="active" value="yes" />
            <ul className="stages">
              {stopped.map(({ p, m }) => (
                <li key={p.id}>
                  {edit && <input type="checkbox" name="id" value={p.id} aria-label="اختيار" />}
                  <span className="name"><Link href={`/maintenance/plans/${p.id}`}>{m?.code}. {m?.name}: {p.task}</Link></span>
                </li>
              ))}
            </ul>
            {edit && <button className="btn ghost sm" type="submit">تفعيل المختارة</button>}
          </form>
        </>
      )}

      {edit && (
        <>
          <h3 className="sec">خطة جديدة</h3>
          <PlanForm
            p={sp.machine ? { machine_id: sp.machine } : null}
            machines={sortedMachines}
            workers={(workers ?? []).map((w) => ({ id: w.id, name: w.full_name }))}
            vendors={vendors ?? []}
          />
        </>
      )}
    </>
  );
}
