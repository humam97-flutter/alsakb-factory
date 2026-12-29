import Link from "next/link";
import { Elapsed } from "@/components/elapsed";
import { Alert, type PageProps } from "@/components/ui";
import { addDays, num, today } from "@/lib/labels";
import { fmtMin, LOG_KIND } from "@/lib/production";
import { supabase } from "@/lib/supabase/server";

// لوحة الإنتاج: مؤشرات مثل أنظمة MES (التسليم بالموعد، الساعات المخططة مقابل الفعلية، التوقفات، الشغل الحالي)
export default async function ProductionDashboard({ searchParams }: PageProps) {
  const sp = await searchParams;
  const t = today();
  const days = [7, 30, 90].includes(Number(sp.d)) ? Number(sp.d) : 30;
  const from = addDays(t, -days);
  const db = await supabase();
  const [{ data: open }, { data: closed }, { data: logs }, { data: live }, { data: centers }, { data: doneStages }, { data: scrap }] = await Promise.all([
    db.from("work_orders").select("id, no, product, status, due_date, priority, hold_reason, stages:work_order_stages(status, plan_end)").in("status", ["new", "in_progress", "on_hold"]),
    db.from("work_orders").select("id, due_date, done_at").in("status", ["done", "delivered"]).gte("done_at", from + "T00:00:00Z"),
    db.from("stage_time_logs").select("kind, reason, minutes, stage:work_order_stages(work_center_id)").gte("started_at", from + "T00:00:00Z").not("minutes", "is", null).limit(5000),
    db.from("stage_time_logs").select("id, kind, reason, started_at, worker:workers(full_name), stage:work_order_stages(name), order:work_orders(id, no, product)").is("ended_at", null).order("started_at"),
    db.from("work_centers").select("id, name").eq("active", true).order("position"),
    db.from("work_order_stages").select("work_center_id, plan_hours, hours, qty_done, qty_rejected").eq("status", "done").gte("done_at", from + "T00:00:00Z").limit(5000),
    db.from("scrap").select("kg").gte("day", from),
  ]);

  const os = open ?? [];
  const late = os.filter((o) => o.due_date && o.due_date < t);
  const hold = os.filter((o) => o.status === "on_hold");
  const atRisk = os.filter((o) => {
    const ends = ((o.stages ?? []) as { status: string; plan_end: string | null }[]).filter((s) => s.status !== "done" && s.plan_end).map((s) => s.plan_end!);
    const end = ends.sort().at(-1);
    return o.due_date && o.due_date >= t && end && end > o.due_date;
  });
  const cl = closed ?? [];
  const onTime = cl.filter((o) => !o.due_date || (o.done_at && String(o.done_at).slice(0, 10) <= o.due_date)).length;
  const otd = cl.length ? Math.round((onTime / cl.length) * 100) : null;

  const ls = (logs ?? []) as unknown as { kind: string; reason: string | null; minutes: number; stage: { work_center_id: string | null } | null }[];
  const workMin = ls.filter((l) => l.kind !== "down").reduce((a, l) => a + Number(l.minutes), 0);
  const downMin = ls.filter((l) => l.kind === "down").reduce((a, l) => a + Number(l.minutes), 0);
  const setupMin = ls.filter((l) => l.kind === "setup").reduce((a, l) => a + Number(l.minutes), 0);
  const avail = workMin + downMin ? Math.round((workMin / (workMin + downMin)) * 100) : null;
  const byReason = new Map<string, number>();
  for (const l of ls.filter((l) => l.kind === "down")) byReason.set(l.reason ?? "بدون سبب", (byReason.get(l.reason ?? "بدون سبب") ?? 0) + Number(l.minutes));
  const reasons = [...byReason].sort((a, b) => b[1] - a[1]);
  const maxReason = reasons[0]?.[1] ?? 1;

  const ds = doneStages ?? [];
  const byCenter = new Map<string, { plan: number; act: number }>();
  for (const s of ds) {
    const k = s.work_center_id ?? "";
    const v = byCenter.get(k) ?? { plan: 0, act: 0 };
    v.plan += Number(s.plan_hours ?? 0);
    v.act += Number(s.hours ?? 0);
    byCenter.set(k, v);
  }
  const cRows = [...(centers ?? []).map((c) => ({ name: c.name, ...(byCenter.get(c.id) ?? { plan: 0, act: 0 }) })), { name: "بدون مركز", ...(byCenter.get("") ?? { plan: 0, act: 0 }) }].filter((r) => r.plan || r.act);
  const maxH = Math.max(1, ...cRows.map((r) => Math.max(r.plan, r.act)));
  const totPlan = cRows.reduce((a, r) => a + r.plan, 0);
  const totAct = cRows.reduce((a, r) => a + r.act, 0);
  const eff = totPlan && totAct ? Math.round((totPlan / totAct) * 100) : null;
  const good = ds.reduce((a, s) => a + Number(s.qty_done ?? 0), 0);
  const bad = ds.reduce((a, s) => a + Number(s.qty_rejected ?? 0), 0);
  const fpy = good + bad ? Math.round((good / (good + bad)) * 100) : null;
  const scrapKg = (scrap ?? []).reduce((a, s) => a + Number(s.kg), 0);

  const K = ({ label, value, tone, href, sub }: { label: string; value: React.ReactNode; tone?: string; href?: string; sub?: string }) => {
    const body = (<><span>{label}</span><b className={`num${tone ? ` tone-${tone}` : ""}`}>{value}</b>{sub && <span className="meta">{sub}</span>}</>);
    return href ? <Link className="kpi" href={href}>{body}</Link> : <div className="kpi">{body}</div>;
  };

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>لوحة الإنتاج</h2>
        <nav className="seg" aria-label="الفترة">
          {[7, 30, 90].map((d) => <Link key={d} href={`/production/dashboard?d=${d}`} className="btn ghost sm" aria-current={d === days ? "page" : undefined} style={d === days ? { fontWeight: 700 } : undefined}>آخر {d} يوم</Link>)}
        </nav>
      </div>
      <div className="kpis">
        <K label="أوامر مفتوحة" value={num(os.length)} href="/production/board" />
        <K label="متأخرة عن الموعد" value={num(late.length)} tone={late.length ? "bad" : undefined} href="/production/board?f=late" />
        <K label="خطتها تتجاوز الموعد" value={num(atRisk.length)} tone={atRisk.length ? "warn" : undefined} href="/production/gantt" />
        <K label="متوقفة" value={num(hold.length)} tone={hold.length ? "bad" : undefined} href="/production/board?f=hold" />
        <K label="التسليم بالموعد" value={otd != null ? `${otd}%` : "—"} tone={otd != null && otd < 80 ? "warn" : "ok"} sub={`${num(cl.length)} أمر خلص`} />
        <K label="كفاءة الوقت (مخطط ÷ فعلي)" value={eff != null ? `${eff}%` : "—"} tone={eff != null && eff < 85 ? "warn" : undefined} sub={`${num(Math.round(totPlan))} س مخطط · ${num(Math.round(totAct))} س فعلي`} />
        <K label="وقت التشغيل من المسجل" value={avail != null ? `${avail}%` : "—"} sub={`توقف ${fmtMin(downMin)} · تهيئة ${fmtMin(setupMin)}`} />
        <K label="الجودة من أول مرة" value={fpy != null ? `${fpy}%` : "—"} sub={`مرفوض ${num(bad)} · هدر ${num(Math.round(scrapKg))} كغم`} />
      </div>

      <h3 className="sec">الشغل الحالي بالورشة <span className="meta">· {num((live ?? []).length)} مؤقت شغال</span></h3>
      {(live ?? []).length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>العامل</th><th>الأمر</th><th>المرحلة</th><th>النوع</th><th className="n">من</th></tr></thead>
            <tbody>
              {(live ?? []).map((l) => {
                const o = l.order as unknown as { id: string; no: number; product: string } | null;
                return (
                  <tr key={l.id}>
                    <td>{(l.worker as unknown as { full_name: string } | null)?.full_name ?? "—"}</td>
                    <td>{o && <Link href={`/orders/${o.id}`}>#{o.no} {o.product}</Link>}</td>
                    <td>{(l.stage as unknown as { name: string } | null)?.name}</td>
                    <td><span className={`pill tone-${LOG_KIND[l.kind]?.tone}`}>{LOG_KIND[l.kind]?.label}</span>{l.reason && <span className="meta"> {l.reason}</span>}</td>
                    <td className="n"><Elapsed since={l.started_at} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="empty">ما اكو مؤقت شغال هسه. العمال يبدون المؤقت من <Link href="/floor">شاشة الورشة</Link>.</div>}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", marginTop: 12 }}>
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>الساعات المخططة مقابل الفعلية <span className="meta">(المراحل المنجزة)</span></h3>
          {cRows.length ? (
            <div className="bars">
              {cRows.map((r) => (
                <div key={r.name} className="b">
                  <span>{r.name}</span>
                  <span className="t" title={`مخطط ${r.plan} · فعلي ${r.act}`}>
                    <i style={{ width: `${(r.plan / maxH) * 100}%`, height: "50%" }} />
                    <i className="act" style={{ width: `${(r.act / maxH) * 100}%` }} />
                  </span>
                  <span className={`num${r.plan && r.act > r.plan * 1.15 ? " neg" : ""}`}>{num(Math.round(r.plan))} / {num(Math.round(r.act))} س</span>
                </div>
              ))}
              <p className="meta" style={{ margin: 0 }}>الأزرق المخطط، والبرتقالي الفعلي من المؤقت أو الساعات المكتوبة.</p>
            </div>
          ) : <p className="meta">تظهر بعد ما تخلص مراحل بيها ساعات مخططة وفعلية.</p>}
        </div>
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>أسباب التوقف</h3>
          {reasons.length ? (
            <div className="bars">
              {reasons.map(([r, m]) => (
                <div key={r} className="b">
                  <span>{r}</span>
                  <span className="t"><i style={{ width: `${(m / maxReason) * 100}%`, background: "var(--bad)" }} /></span>
                  <span className="num">{fmtMin(m)}</span>
                </div>
              ))}
            </div>
          ) : <p className="meta">ما مسجل توقفات بهذي الفترة. العامل يختار «توقف بسبب…» من شاشة الورشة.</p>}
        </div>
      </div>

      {(late.length > 0 || hold.length > 0) && (
        <>
          <h3 className="sec">تحتاج انتباه</h3>
          <ul className="stages panel">
            {[...hold, ...late.filter((o) => o.status !== "on_hold")].map((o) => (
              <li key={o.id}>
                <span className="name"><Link href={`/orders/${o.id}`}>#{o.no} · {o.product}</Link></span>
                {o.status === "on_hold" ? <span className="pill tone-bad">متوقف{o.hold_reason ? `: ${o.hold_reason}` : ""}</span> : <span className="pill tone-bad">متأخر من <span className="num">{o.due_date}</span></span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
