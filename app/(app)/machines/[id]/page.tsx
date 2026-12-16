import Link from "next/link";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { MAINT_KIND, MAINT_STATE, money, today } from "@/lib/labels";
import { fmtHours, hoursPerCalendarDay, partLife, type Usage } from "@/lib/machines";
import { supabase } from "@/lib/supabase/server";

// نظرة عامة: أرقام الفترة (ساعات، أعطال، توقف، كلفة)، القطع اللي قرب تبديلها، وتاريخ الماكنة
export default async function MachinePage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const t = today();
  const from = sp.from || t.slice(0, 4) + "-01-01";
  const to = sp.to || t;
  const me = await getMe();
  const db = await supabase();
  const [{ data: m }, { data: u }, { data: hours }, { data: maint }, { data: parts }, { data: changes }] = await Promise.all([
    db.from("machines").select("*").eq("id", id).maybeSingle(),
    db.from("machine_usage").select("*").eq("machine_id", id).maybeSingle(),
    db.from("machine_hours").select("day, hours").eq("machine_id", id).gte("day", from).lte("day", to),
    db.from("maintenance").select("*").eq("machine_id", id).gte("day", from).lte("day", to).order("day", { ascending: false }),
    db.from("machine_parts").select("id, name, part_no, life_hours, life_days, installed_on, installed_hours").eq("machine_id", id),
    db.from("part_changes").select("part_id, day, hours_at").eq("machine_id", id),
  ]);
  if (!m) return null;
  const list = maint ?? [];
  const ids = list.map((r) => r.id);
  const { data: costs } = ids.length
    ? await db.from("maintenance_costs").select("maintenance_id, cost_total").in("maintenance_id", ids)
    : { data: [] as { maintenance_id: string; cost_total: number }[] };
  const costOf = new Map((costs ?? []).map((c) => [c.maintenance_id, Number(c.cost_total)]));

  // أرقام الفترة
  const workH = (hours ?? []).reduce((s, h) => s + Number(h.hours), 0);
  const workD = (hours ?? []).length;
  const breakdowns = list.filter((r) => r.kind === "breakdown").length;
  const downH = list.reduce((s, r) => s + Number(r.downtime_hours ?? 0), 0);
  const downPct = workH + downH > 0 ? (downH / (workH + downH)) * 100 : 0;
  const mtbf = breakdowns ? workH / breakdowns : null;
  const costMaint = list.filter((r) => r.kind !== "part").reduce((s, r) => s + (costOf.get(r.id) ?? Number(r.cost ?? 0)), 0);
  const costParts = list.filter((r) => r.kind === "part").reduce((s, r) => s + (costOf.get(r.id) ?? Number(r.cost ?? 0)), 0);
  const costRun = workH * Number(m.hour_rate ?? 0);
  const costTotal = costMaint + costParts + costRun;

  // القطع اللي حان أو قرب تبديلها
  const usage = u as Usage | null;
  const meter = usage ? Number(usage.hours_total) : 0;
  const perDay = hoursPerCalendarDay(usage, Number(m.hours_day ?? 8));
  const soon = (parts ?? [])
    .map((p) => ({ p, l: partLife(p, changes ?? [], meter, perDay, t) }))
    .filter((x) => x.l.tone === "bad" || x.l.tone === "warn")
    .sort((a, b) => (a.l.leftDays ?? 0) - (b.l.leftDays ?? 0));

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <form className="bar" method="get">
        <label className="row" style={{ fontSize: 13 }}>من <input type="date" name="from" defaultValue={from} style={{ width: 150 }} /></label>
        <label className="row" style={{ fontSize: 13 }}>إلى <input type="date" name="to" defaultValue={to} style={{ width: 150 }} /></label>
        <button className="btn ghost" type="submit">عرض</button>
      </form>
      <div className="kpis">
        <div className="kpi"><b>{fmtHours(workH)}</b><span>{`ساعات العمل (${workD} يوم)`}</span></div>
        <div className="kpi"><b className={breakdowns ? "tone-warn" : ""}>{breakdowns}</b><span>الأعطال</span></div>
        <div className="kpi"><b className={downPct > 10 ? "tone-bad" : downPct > 3 ? "tone-warn" : ""}>{downPct.toFixed(1)}%</b><span>{`نسبة التوقف (${Math.round(downH)} ساعة)`}</span></div>
        <div className="kpi"><b>{mtbf !== null ? fmtHours(mtbf) : "—"}</b><span>معدل الشغل بين عطلين</span></div>
        <div className="kpi"><b>{money(costTotal)}</b><span>كلفة الماكنة بالفترة</span></div>
      </div>

      <h3 className="sec" style={{ marginTop: 0 }}>الكلفة بالفترة</h3>
      <div className="tbl">
        <table>
          <tbody>
            <tr><td>الصيانة والأعطال (شغل + قطع من المخزن)</td><td className="n num">{money(costMaint)}</td></tr>
            <tr><td>تبديل القطع</td><td className="n num">{money(costParts)}</td></tr>
            <tr><td>{`التشغيل (${Math.round(workH)} ساعة × ${money(m.hour_rate)})`}</td><td className="n num">{money(costRun)}</td></tr>
            <tr><th>المجموع</th><th className="n num">{money(costTotal)}</th></tr>
          </tbody>
        </table>
      </div>
      {!workD && <p className="meta">ما مسجل ساعات عمل بهاي الفترة، فكلفة التشغيل والنسب ناقصة. سجلها من تبويب «ساعات وأيام العمل».</p>}

      <h3 className="sec">قطع حان أو قرب تبديلها</h3>
      {soon.length ? (
        <ul className="timeline">
          {soon.map(({ p, l }) => (
            <li key={p.id}>
              <span className={`pill tone-${l.tone}`}>{l.label}</span>
              <Link href={`/machines/${id}/parts/${p.id}`}><b>{p.name}</b></Link>
              {p.part_no && <span className="meta num">{p.part_no}</span>}
              {l.due && <span className="meta">المتوقع: <span className="num">{l.due}</span></span>}
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          ماكو قطع مستحقة. <Link href={`/machines/${id}/parts`}>شوف كل الأجزاء</Link>
        </div>
      )}

      <h3 className="sec">تاريخ الماكنة (صيانة، أعطال، تبديل قطع)</h3>
      {list.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>الحالة</th><th>الوصف</th><th>نفذها</th><th className="n">التوقف</th><th className="n">الكلفة</th></tr></thead>
            <tbody>
              {list.map((h) => (
                <tr key={h.id}>
                  <td className="num">{can.production(me.role) ? <Link href={`/maintenance/${h.id}`}>{h.day}</Link> : h.day}</td>
                  <td><Pill map={MAINT_KIND} value={h.kind} /></td>
                  <td><Pill map={MAINT_STATE} value={h.state} /></td>
                  <td style={{ whiteSpace: "normal" }}>{h.description}</td>
                  <td>{h.done_by}</td>
                  <td className="n num">{h.downtime_hours ? `${Number(h.downtime_hours)} س` : "—"}</td>
                  <td className="n num">{money(costOf.get(h.id) ?? h.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ما بيه شي مسجل بهاي الفترة.</div>
      )}

      {(m.needs_air || m.needs_hydraulic) && (
        <>
          <h3 className="sec">الهواء والهيدروليك</h3>
          <div className="tbl">
            <table>
              <tbody>
                {m.needs_air && (
                  <tr>
                    <th>الهواء المضغوط</th>
                    <td>
                      <div className="meta">
                        {m.air_pressure_bar != null && <span>الضغط: <b className="num">{Number(m.air_pressure_bar)}</b> بار</span>}
                        {m.air_flow_lpm != null && <span>الاستهلاك: <b className="num">{Number(m.air_flow_lpm)}</b> لتر/دقيقة</span>}
                        {m.air_source && <span>المصدر: {m.air_source}</span>}
                        {m.air_notes && <span>{m.air_notes}</span>}
                      </div>
                    </td>
                  </tr>
                )}
                {m.needs_hydraulic && (
                  <tr>
                    <th>الهيدروليك</th>
                    <td>
                      <div className="meta">
                        {m.hyd_pressure_bar != null && <span>الضغط: <b className="num">{Number(m.hyd_pressure_bar)}</b> بار</span>}
                        {m.hyd_oil_type && <span>الزيت: {m.hyd_oil_type}</span>}
                        {m.hyd_tank_l != null && <span>الخزان: <b className="num">{Number(m.hyd_tank_l)}</b> لتر</span>}
                        {m.hyd_pump && <span>المضخة: {m.hyd_pump}</span>}
                        {m.hyd_notes && <span>{m.hyd_notes}</span>}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {(m.supplier || m.notes || m.next_service) && (
        <>
          <h3 className="sec">معلومات</h3>
          <div className="panel">
            <div className="meta">
              {m.supplier && <span>الوكيل: {m.supplier}</span>}
              {m.next_service && <span>الصيانة القادمة: <span className="num">{m.next_service}</span>{m.next_service <= t && <b className="tone-warn"> مستحقة</b>}</span>}
              <span>ساعات اليوم المعتادة: <span className="num">{Number(m.hours_day ?? 8)}</span></span>
            </div>
            {m.notes && <p style={{ whiteSpace: "pre-wrap", margin: "8px 0 0" }}>{m.notes}</p>}
          </div>
        </>
      )}
    </>
  );
}
