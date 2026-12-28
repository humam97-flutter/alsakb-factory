import Link from "next/link";
import { GroupedBars, StackBar } from "@/components/charts";
import type { PageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { money, today } from "@/lib/labels";
import { fmtDuration, repairHours } from "@/lib/maintenance";
import { supabase } from "@/lib/supabase/server";

const MONTHS = ["ك2", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "ت1", "ت2", "ك1"];
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// مؤشرات الصيانة: المعدل بين عطلة وعطلة (MTBF)، معدل وقت التصليح (MTTR)، الجاهزية، والكلفة
export default async function MaintReportsPage({ searchParams }: PageProps) {
  await requireRole(can.production);
  const sp = await searchParams;
  const t = today();
  const from = sp.from || t.slice(0, 4) + "-01-01";
  const to = sp.to || t;
  const db = await supabase();
  const [{ data: rows }, { data: costs }, { data: hours }, { data: machines }] = await Promise.all([
    db.from("maintenance").select("id, machine_id, kind, stage, day, cause, downtime_hours, labor_hours, reported_at, finished_at, technician_id, vendor_id, vendor_cost, tech:workers(full_name), vendor:suppliers(name)").gte("day", from).lte("day", to),
    db.from("maintenance_costs").select("maintenance_id, cost_total, cost_parts").gte("day", from).lte("day", to),
    db.from("machine_hours").select("machine_id, hours").gte("day", from).lte("day", to),
    db.from("machines").select("id, code, name"),
  ]);
  const list = rows ?? [];
  const costOf = new Map((costs ?? []).map((c) => [c.maintenance_id, Number(c.cost_total)]));
  const workBy = new Map<string, number>();
  for (const h of hours ?? []) workBy.set(h.machine_id, (workBy.get(h.machine_id) ?? 0) + Number(h.hours));

  // لكل ماكنة
  const per = (machines ?? [])
    .map((m) => {
      const mine = list.filter((r) => r.machine_id === m.id);
      const br = mine.filter((r) => r.kind === "breakdown");
      const workH = workBy.get(m.id) ?? 0;
      const downH = mine.reduce((s, r) => s + Number(r.downtime_hours ?? 0), 0);
      const fixes = br.filter((r) => r.stage === "done").map(repairHours).filter((x): x is number => x !== null);
      return {
        m,
        workH,
        breakdowns: br.length,
        periodic: mine.filter((r) => r.kind === "periodic").length,
        downH,
        mtbf: br.length && workH ? workH / br.length : null,
        mttr: avg(fixes),
        avail: workH + downH > 0 ? (workH / (workH + downH)) * 100 : null,
        cost: mine.reduce((s, r) => s + (costOf.get(r.id) ?? 0), 0),
      };
    })
    .filter((x) => x.workH || x.breakdowns || x.periodic || x.cost)
    .sort((a, b) => b.breakdowns - a.breakdowns || b.cost - a.cost);

  const allBr = list.filter((r) => r.kind === "breakdown");
  const totWork = per.reduce((s, x) => s + x.workH, 0);
  const totDown = per.reduce((s, x) => s + x.downH, 0);
  const totCost = list.reduce((s, r) => s + (costOf.get(r.id) ?? 0), 0);
  const mttrAll = avg(allBr.filter((r) => r.stage === "done").map(repairHours).filter((x): x is number => x !== null));
  const kinds = { breakdown: 0, periodic: 0, part: 0, inspection: 0 } as Record<string, number>;
  for (const r of list) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  const planned = kinds.periodic + kinds.inspection;
  const plannedPct = list.length ? (planned / list.length) * 100 : 0;

  // الكلفة الشهرية حسب النوع
  const months: string[] = [];
  for (let d = from.slice(0, 7); d <= to.slice(0, 7) && months.length < 24; ) {
    months.push(d);
    const [y, mo] = d.split("-").map(Number);
    d = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
  }
  const monthCost = (kind: string[]) => months.map((ym) => list.filter((r) => r.day.startsWith(ym) && kind.includes(r.kind)).reduce((s, r) => s + (costOf.get(r.id) ?? 0), 0));
  const monthDown = months.map((ym) => list.filter((r) => r.day.startsWith(ym)).reduce((s, r) => s + Number(r.downtime_hours ?? 0), 0));

  // الفنيين والشركات
  const techs = new Map<string, { name: string; jobs: number; labor: number; fixes: number[]; cost: number }>();
  const vendors = new Map<string, { name: string; jobs: number; cost: number }>();
  for (const r of list) {
    if (r.technician_id) {
      const e = techs.get(r.technician_id) ?? { name: (r.tech as unknown as { full_name: string })?.full_name ?? "—", jobs: 0, labor: 0, fixes: [], cost: 0 };
      e.jobs++;
      e.labor += Number(r.labor_hours ?? 0);
      const h = r.kind === "breakdown" && r.stage === "done" ? repairHours(r) : null;
      if (h !== null) e.fixes.push(h);
      e.cost += costOf.get(r.id) ?? 0;
      techs.set(r.technician_id, e);
    }
    if (r.vendor_id) {
      const e = vendors.get(r.vendor_id) ?? { name: (r.vendor as unknown as { name: string })?.name ?? "—", jobs: 0, cost: 0 };
      e.jobs++;
      e.cost += Number(r.vendor_cost ?? 0);
      vendors.set(r.vendor_id, e);
    }
  }

  // أكثر أسباب الأعطال
  const causes = new Map<string, number>();
  for (const r of allBr) if (r.cause) causes.set(r.cause.trim(), (causes.get(r.cause.trim()) ?? 0) + 1);
  const topCauses = [...causes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);

  return (
    <>
      <form className="bar" method="get">
        <h2>تقارير الصيانة</h2>
        <div className="row">
          <label className="row" style={{ fontSize: 13 }}>من <input type="date" name="from" defaultValue={from} style={{ width: 150 }} /></label>
          <label className="row" style={{ fontSize: 13 }}>إلى <input type="date" name="to" defaultValue={to} style={{ width: 150 }} /></label>
          <button className="btn ghost" type="submit">عرض</button>
        </div>
      </form>

      <div className="kpis">
        <div className="kpi"><span>كلفة الصيانة</span><b>{money(totCost)}</b></div>
        <div className="kpi"><span>عدد الأعطال</span><b>{allBr.length}</b></div>
        <div className="kpi"><span>المعدل بين عطلة وعطلة (MTBF)</span><b>{allBr.length && totWork ? fmtDuration(totWork / allBr.length) : "—"}</b></div>
        <div className="kpi"><span>معدل وقت التصليح (MTTR)</span><b>{fmtDuration(mttrAll)}</b></div>
        <div className="kpi"><span>جاهزية المكائن</span><b>{totWork + totDown > 0 ? `${((totWork / (totWork + totDown)) * 100).toFixed(1)}%` : "—"}</b></div>
        <div className="kpi"><span>الصيانة المخططة من الكل</span><b className={plannedPct >= 60 ? "tone-ok" : plannedPct < 40 && list.length ? "tone-warn" : ""}>{plannedPct.toFixed(0)}%</b></div>
      </div>
      <p className="meta" style={{ marginTop: -10 }}>
        MTBF = ساعات الشغل ÷ عدد الأعطال (كل ما زاد أحسن). MTTR = معدل الوقت من البلاغ لحد ما تخلص (كل ما قل أحسن). ساعات الشغل من «ساعات وأيام العمل» بكل ماكنة.
        الهدف تكون الصيانة الدورية والفحص أكثر من 60% من شغل الصيانة.
      </p>

      <div className="panel">
        <StackBar
          parts={[
            { label: "أعطال", value: kinds.breakdown, color: "var(--bad)" },
            { label: "دورية", value: kinds.periodic, color: "var(--info)" },
            { label: "فحص", value: kinds.inspection, color: "var(--mut)" },
            { label: "تبديل قطع", value: kinds.part, color: "var(--warn)" },
          ]}
        />
      </div>

      {months.length > 1 && (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, marginTop: 16 }}>
          <div className="panel">
            <h3 className="sec" style={{ marginTop: 0 }}>الكلفة الشهرية</h3>
            <GroupedBars
              labels={months.map((m) => MONTHS[Number(m.slice(5)) - 1])}
              series={[
                { name: "أعطال", color: "var(--bad)", values: monthCost(["breakdown"]) },
                { name: "دورية وفحص", color: "var(--info)", values: monthCost(["periodic", "inspection"]) },
                { name: "تبديل قطع", color: "var(--warn)", values: monthCost(["part"]) },
              ]}
            />
          </div>
          <div className="panel">
            <h3 className="sec" style={{ marginTop: 0 }}>ساعات التوقف الشهرية</h3>
            <GroupedBars labels={months.map((m) => MONTHS[Number(m.slice(5)) - 1])} series={[{ name: "ساعات التوقف", color: "var(--bad)", values: monthDown }]} unit="ساعة" />
          </div>
        </div>
      )}

      <h3 className="sec">حسب الماكنة</h3>
      {per.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>الماكنة</th><th className="n">ساعات الشغل</th><th className="n">أعطال</th><th className="n">دورية</th><th className="n">التوقف</th><th className="n">MTBF</th><th className="n">MTTR</th><th className="n">الجاهزية</th><th className="n">الكلفة</th></tr></thead>
            <tbody>
              {per.map((x) => (
                <tr key={x.m.id}>
                  <td><Link href={`/machines/${x.m.id}`}>{x.m.code}. {x.m.name}</Link></td>
                  <td className="n num">{Math.round(x.workH).toLocaleString("en-US")}</td>
                  <td className={`n num ${x.breakdowns >= 3 ? "tone-bad" : ""}`}>{x.breakdowns}</td>
                  <td className="n num">{x.periodic}</td>
                  <td className="n num">{x.downH ? `${x.downH} س` : "—"}</td>
                  <td className="n">{fmtDuration(x.mtbf)}</td>
                  <td className="n">{fmtDuration(x.mttr)}</td>
                  <td className={`n num ${x.avail !== null && x.avail < 90 ? "tone-warn" : ""}`}>{x.avail !== null ? `${x.avail.toFixed(1)}%` : "—"}</td>
                  <td className="n num">{money(x.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ماكو بيانات بهالفترة.</div>
      )}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
        <div>
          <h3 className="sec">الفنيين</h3>
          {techs.size ? (
            <div className="tbl">
              <table>
                <thead><tr><th>الفني</th><th className="n">الأوامر</th><th className="n">ساعات الشغل</th><th className="n">معدل التصليح</th></tr></thead>
                <tbody>
                  {[...techs.values()].sort((a, b) => b.jobs - a.jobs).map((e) => (
                    <tr key={e.name}><td>{e.name}</td><td className="n num">{e.jobs}</td><td className="n num">{e.labor || "—"}</td><td className="n">{fmtDuration(avg(e.fixes))}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="empty">ما محدد فني لأي أمر بهالفترة.</div>}
        </div>
        <div>
          <h3 className="sec">الشركات الخارجية</h3>
          {vendors.size ? (
            <div className="tbl">
              <table>
                <thead><tr><th>الشركة</th><th className="n">الأوامر</th><th className="n">فواتيرها</th></tr></thead>
                <tbody>
                  {[...vendors.values()].sort((a, b) => b.cost - a.cost).map((e) => (
                    <tr key={e.name}><td>{e.name}</td><td className="n num">{e.jobs}</td><td className="n num">{money(e.cost)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="empty">ماكو شغل لشركات خارجية بهالفترة.</div>}
        </div>
        <div>
          <h3 className="sec">أكثر أسباب الأعطال</h3>
          {topCauses.length ? (
            <ul className="stages panel">
              {topCauses.map(([c, n]) => <li key={c}><span className="name">{c}</span><span className="num">{n}</span></li>)}
            </ul>
          ) : <div className="empty">اكتب «سبب العطل» بأوامر الصيانة حتى تطلع هنا.</div>}
        </div>
      </div>
    </>
  );
}
