import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { money, num, today } from "@/lib/labels";
import type { Usage } from "@/lib/machines";
import { MAINT_STAGE, planEvery, planState } from "@/lib/maintenance";
import { supabase } from "@/lib/supabase/server";
import { addPlanPart, deletePlan, deletePlanPart, donePlan, startPlan, togglePlans } from "../../actions";
import { PlanForm } from "../plan-form";

export default async function PlanPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getMe();
  const edit = can.production(me.role);
  const db = await supabase();
  const [{ data: p }, { data: machines }, { data: workers }, { data: vendors }, { data: parts }, { data: materials }, { data: runs }] = await Promise.all([
    db.from("maintenance_plans").select("*").eq("id", id).maybeSingle(),
    db.from("machines").select("id, code, name, hours_day"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
    db.from("suppliers").select("id, name").order("name"),
    db.from("maintenance_plan_parts").select("id, qty, material:materials(id, name, spec, unit, qty, unit_price)").eq("plan_id", id),
    edit ? db.from("materials").select("id, name, spec, unit, kind").order("name") : Promise.resolve({ data: [] as any[] }),
    db.from("maintenance").select("id, no, day, stage, done_by, hours_at").eq("plan_id", id).order("day", { ascending: false }).limit(50),
  ]);
  if (!p) notFound();
  const m = (machines ?? []).find((x) => x.id === p.machine_id);
  const { data: u } = await db.from("machine_usage").select("*").eq("machine_id", p.machine_id).maybeSingle();
  const s = planState(p, (u as Usage) ?? null, Number(m?.hours_day ?? 8), today());
  const runIds = (runs ?? []).map((r) => r.id);
  const { data: costs } = runIds.length ? await db.from("maintenance_costs").select("maintenance_id, cost_total").in("maintenance_id", runIds) : { data: [] };
  const costOf = new Map((costs ?? []).map((c) => [c.maintenance_id, Number(c.cost_total)]));
  const partsValue = (parts ?? []).reduce((a, x) => {
    const mt = x.material as unknown as { unit_price: number | null };
    return a + Number(x.qty) * Number(mt?.unit_price ?? 0);
  }, 0);

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <div className="row">
          <h2>{p.task}</h2>
          <span className={`pill tone-${s.tone}`}>{s.label}</span>
          {!p.active && <span className="pill tone-mut">موقفة</span>}
        </div>
        <Link className="btn ghost" href={`/machines/${p.machine_id}`}>{m?.code}. {m?.name}</Link>
      </div>
      <div className="kpis">
        <div className="kpi"><span>كل</span><b>{planEvery(p)}</b></div>
        <div className="kpi"><span>آخر مرة</span><b>{p.last_done ?? "—"}</b></div>
        <div className="kpi"><span>الموعد الجاي</span><b>{s.due}</b></div>
        {s.leftHours !== null && <div className="kpi"><span>الساعات الباقية</span><b>{Math.round(s.leftHours)}</b></div>}
        <div className="kpi"><span>انعملت</span><b>{runs?.length ?? 0} مرة</b></div>
      </div>
      {edit && p.active && (
        <div className="row" style={{ marginBottom: 16 }}>
          <form action={startPlan}>
            <input type="hidden" name="id" value={p.id} />
            <button className="btn" type="submit">ابدأ هسه (أمر صيانة بقائمة الفحص)</button>
          </form>
          <form action={donePlan}>
            <input type="hidden" name="id" value={p.id} />
            <input type="hidden" name="back" value={`/maintenance/plans/${p.id}`} />
            <button className="btn ghost" type="submit">انجزت هسه</button>
          </form>
        </div>
      )}

      <h3 className="sec">قطع الغيار اللازمة {partsValue > 0 && <span className="meta">(تقريباً {money(partsValue)})</span>}</h3>
      <div className="panel">
        {parts?.length ? (
          <ul className="stages">
            {parts.map((x) => {
              const mt = x.material as unknown as { name: string; spec: string | null; unit: string; qty: number };
              const short = Number(mt.qty) < Number(x.qty);
              return (
                <li key={x.id}>
                  <span className="name">{mt.name}{mt.spec ? ` · ${mt.spec}` : ""}: {num(x.qty)} {mt.unit}</span>
                  <span className={`meta ${short ? "tone-bad" : ""}`}>بالمخزن {num(mt.qty)}{short ? " (ما تكفي)" : ""}</span>
                  {edit && (
                    <form action={deletePlanPart}>
                      <input type="hidden" name="id" value={x.id} />
                      <input type="hidden" name="plan_id" value={p.id} />
                      <button className="btn ghost sm" type="submit" aria-label="حذف القطعة">×</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="meta" style={{ marginTop: 0 }}>ماكو قطع. ضيف اللي تنصرف كل مرة (زيت، فلتر...) وتنصرف وحدها من المخزن.</p>
        )}
        {edit && (
          <form action={addPlanPart} className="row" style={{ marginTop: 10 }}>
            <input type="hidden" name="plan_id" value={p.id} />
            <select name="material_id" required defaultValue="" aria-label="القطعة" style={{ flex: "1 1 220px", width: "auto" }}>
              <option value="" disabled>اختر من المخزن</option>
              {[...(materials ?? [])].sort((a, b) => Number(b.kind === "قطع غيار") - Number(a.kind === "قطع غيار")).map((x) => (
                <option key={x.id} value={x.id}>{x.name}{x.spec ? ` · ${x.spec}` : ""} ({x.unit})</option>
              ))}
            </select>
            <input name="qty" type="number" step="any" min="0" required placeholder="الكمية" aria-label="الكمية" style={{ width: 100 }} />
            <button className="btn ghost" type="submit">+ قطعة</button>
          </form>
        )}
      </div>

      <h3 className="sec">مرات التنفيذ</h3>
      {runs?.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>#</th><th>التاريخ</th><th>المرحلة</th><th>نفذها</th><th className="n">العداد</th><th className="n">الكلفة</th></tr></thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="num"><Link href={`/maintenance/${r.id}`}>{r.no}</Link></td>
                  <td className="num">{r.day}</td>
                  <td><Pill map={MAINT_STAGE} value={r.stage} /></td>
                  <td>{r.done_by}</td>
                  <td className="n num">{r.hours_at !== null ? num(r.hours_at) : "—"}</td>
                  <td className="n num">{money(costOf.get(r.id) ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ما انعملت بعد من النظام.</div>
      )}

      {edit && (
        <>
          <h3 className="sec">تعديل الخطة</h3>
          <PlanForm
            p={p}
            machines={[...(machines ?? [])].sort((a, b) => Number(a.code) - Number(b.code))}
            workers={(workers ?? []).map((w) => ({ id: w.id, name: w.full_name }))}
            vendors={vendors ?? []}
          />
          <div className="row" style={{ marginTop: 12 }}>
            <form action={togglePlans}>
              <input type="hidden" name="id" value={p.id} />
              <input type="hidden" name="active" value={p.active ? "no" : "yes"} />
              <button className="btn ghost sm" type="submit">{p.active ? "إيقاف الخطة" : "تفعيل الخطة"}</button>
            </form>
            <form action={deletePlan}>
              <input type="hidden" name="id" value={p.id} />
              <button className="btn ghost sm" type="submit">حذف الخطة</button>
            </form>
          </div>
        </>
      )}
    </>
  );
}
