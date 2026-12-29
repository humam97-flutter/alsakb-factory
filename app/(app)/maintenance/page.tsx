import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { MAINT_KIND, money, today } from "@/lib/labels";
import { hoursPerCalendarDay, partLife, type Usage } from "@/lib/machines";
import { MAINT_PRIORITY, MAINT_STAGE, PRIORITY_RANK, STAGE_ORDER, fmtDuration, hoursBetween, planState } from "@/lib/maintenance";
import { supabase } from "@/lib/supabase/server";
import { setStage } from "./actions";

type Row = Record<string, any>;

// لوحة الصيانة: الأوامر المفتوحة حسب الأولوية، الخطط والقطع اللي حانت، والسجل المنجز
export default async function MaintenancePage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const edit = can.production(me.role);
  const db = await supabase();
  const t = today();
  const from = sp.from || t.slice(0, 7) + "-01";
  const to = sp.to || t;

  let doneQ = db.from("maintenance").select("*, machine:machines(code, name), tech:workers(full_name), vendor:suppliers(name)").eq("stage", "done").gte("day", from).lte("day", to);
  if (sp.machine) doneQ = doneQ.eq("machine_id", sp.machine);
  if (sp.tech) doneQ = doneQ.eq("technician_id", sp.tech);
  if (sp.kind) doneQ = doneQ.eq("kind", sp.kind);

  const [{ data: openRows }, { data: doneRows }, { data: machines }, { data: workers }, { data: plans }, { data: usage }, { data: parts }, { data: changes }] = await Promise.all([
    db.from("maintenance").select("*, machine:machines(code, name), tech:workers(full_name), vendor:suppliers(name)").neq("stage", "done"),
    doneQ.order("day", { ascending: false }).limit(300),
    db.from("machines").select("id, code, name, status, hours_day"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
    db.from("maintenance_plans").select("id, machine_id, task, every_days, every_hours, last_done, last_hours, next_due").eq("active", true),
    db.from("machine_usage").select("*"),
    db.from("machine_parts").select("id, machine_id, name, life_hours, life_days, installed_on, installed_hours").eq("active", true),
    db.from("part_changes").select("part_id, day, hours_at"),
  ]);
  const ids = (doneRows ?? []).map((r) => r.id);
  const { data: costs } = ids.length ? await db.from("maintenance_costs").select("maintenance_id, cost_total").in("maintenance_id", ids) : { data: [] };
  const costOf = new Map((costs ?? []).map((c) => [c.maintenance_id, Number(c.cost_total)]));

  const mById = new Map((machines ?? []).map((m) => [m.id, m]));
  const uById = new Map((usage ?? []).map((u) => [u.machine_id, u as Usage]));
  const sortedMachines = [...(machines ?? [])].sort((a, b) => Number(a.code) - Number(b.code));

  let open = (openRows ?? []) as Row[];
  if (sp.machine) open = open.filter((r) => r.machine_id === sp.machine);
  if (sp.tech) open = open.filter((r) => r.technician_id === sp.tech);
  open.sort((a, b) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2) || String(a.reported_at).localeCompare(String(b.reported_at)));

  // الخطط اللي حانت أو قربت (بالأيام أو بالساعات)
  const duePlans = (plans ?? [])
    .map((p) => {
      const m = mById.get(p.machine_id);
      return { p, m, s: planState(p, uById.get(p.machine_id) ?? null, Number(m?.hours_day ?? 8), t) };
    })
    .filter((x) => x.s.tone !== "ok")
    .sort((a, b) => a.s.leftDays - b.s.leftDays);

  // القطع اللي حان أو قرب تبديلها بكل المكائن
  const dueParts = (parts ?? [])
    .map((p) => {
      const m = mById.get(p.machine_id);
      const u = uById.get(p.machine_id) ?? null;
      return { p, m, l: partLife(p, changes ?? [], u ? Number(u.hours_total) : 0, hoursPerCalendarDay(u, Number(m?.hours_day ?? 8)), t) };
    })
    .filter((x) => x.l.tone === "bad" || x.l.tone === "warn")
    .sort((a, b) => (a.l.leftDays ?? 0) - (b.l.leftDays ?? 0));

  const stopped = (machines ?? []).filter((m) => m.status === "broken").length;
  const urgent = open.filter((r) => r.priority === "urgent").length;
  const now = new Date().toISOString();
  const doneCost = (doneRows ?? []).reduce((s, r) => s + (costOf.get(r.id) ?? Number(r.cost ?? 0)), 0);
  const filterQs = (extra: Record<string, string>) => new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && !["ok", "error"].includes(k))) as Record<string, string>, ...extra }).toString();

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>الصيانة</h2>
        <div className="row">
          <Link className="btn ghost" href="/maintenance/quick">بلاغ سريع</Link>
          <Link className="btn" href="/maintenance/new">+ أمر صيانة</Link>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi"><span>أوامر مفتوحة</span><b>{open.length}</b></div>
        <div className="kpi"><span>عاجلة</span><b className={urgent ? "tone-bad" : ""}>{urgent}</b></div>
        <div className="kpi"><span>مكائن واكفة</span><b className={stopped ? "tone-bad" : ""}>{stopped}</b></div>
        <Link className="kpi" href="/maintenance/plans"><span>صيانة دورية حانت أو قربت</span><b className={duePlans.some((x) => x.s.tone === "bad") ? "tone-warn" : ""}>{duePlans.length}</b></Link>
        <div className="kpi"><span>قطع قرب تبديلها</span><b>{dueParts.length}</b></div>
      </div>

      <form className="bar" method="get">
        <select name="machine" defaultValue={sp.machine ?? ""} aria-label="الماكنة" style={{ width: 180 }}>
          <option value="">كل المكائن</option>
          {sortedMachines.map((m) => <option key={m.id} value={m.id}>{m.code}. {m.name}</option>)}
        </select>
        <select name="tech" defaultValue={sp.tech ?? ""} aria-label="الفني" style={{ width: 160 }}>
          <option value="">كل الفنيين</option>
          {(workers ?? []).map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
        </select>
        <button className="btn ghost" type="submit">عرض</button>
      </form>

      <h3 className="sec" style={{ marginTop: 0 }}>الأوامر المفتوحة</h3>
      {open.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>#</th><th>الماكنة</th><th>الأولوية</th><th>النوع</th><th>المرحلة</th><th>الوصف</th><th>الفني</th><th>من</th><th></th></tr></thead>
            <tbody>
              {open.map((r) => {
                const m = r.machine as { code: string; name: string };
                const tech = (r.tech as { full_name: string } | null)?.full_name ?? (r.vendor as { name: string } | null)?.name ?? r.done_by;
                const next = STAGE_ORDER[STAGE_ORDER.indexOf(r.stage) + 1];
                return (
                  <tr key={r.id}>
                    <td className="num"><Link href={`/maintenance/${r.id}`}>{r.no ?? "—"}</Link></td>
                    <td>{m.code}. {m.name}</td>
                    <td><Pill map={MAINT_PRIORITY} value={r.priority} /></td>
                    <td><Pill map={MAINT_KIND} value={r.kind} /></td>
                    <td><Pill map={MAINT_STAGE} value={r.stage} /></td>
                    <td style={{ whiteSpace: "normal", minWidth: 200 }}><Link href={`/maintenance/${r.id}`}>{r.description || "—"}</Link></td>
                    <td>{tech ?? <span className="meta">ما محدد</span>}</td>
                    <td className="meta">{fmtDuration(hoursBetween(r.reported_at, now))}</td>
                    <td>
                      {edit && next && (
                        <form action={setStage}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="stage" value={next} />
                          <input type="hidden" name="back" value="/maintenance" />
                          <button className="btn ghost sm" type="submit">← {MAINT_STAGE[next].label}</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ماكو أوامر صيانة مفتوحة.</div>
      )}

      {(duePlans.length > 0 || dueParts.length > 0) && (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
          {duePlans.length > 0 && (
            <div>
              <h3 className="sec">صيانة دورية حانت أو قربت</h3>
              <ul className="stages panel">
                {duePlans.slice(0, 12).map(({ p, m, s }) => (
                  <li key={p.id}>
                    <span className={`pill tone-${s.tone}`}>{s.label}</span>
                    <span className="name"><Link href={`/maintenance/plans/${p.id}`}>{m?.code}. {m?.name}: {p.task}</Link></span>
                    <span className="num meta">{s.leftHours !== null && s.byHours ? `${Math.round(s.leftHours)} ساعة` : s.due}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dueParts.length > 0 && (
            <div>
              <h3 className="sec">قطع حان أو قرب تبديلها</h3>
              <ul className="stages panel">
                {dueParts.slice(0, 12).map(({ p, m, l }) => (
                  <li key={p.id}>
                    <span className={`pill tone-${l.tone}`}>{l.label}</span>
                    <span className="name"><Link href={`/machines/${p.machine_id}/parts/${p.id}`}>{m?.code}. {m?.name}: {p.name}</Link></span>
                    <span className="num meta">{l.due ?? ""}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <h3 className="sec">المنجزة</h3>
      <form className="bar" method="get">
        {sp.machine && <input type="hidden" name="machine" value={sp.machine} />}
        {sp.tech && <input type="hidden" name="tech" value={sp.tech} />}
        <label className="row" style={{ fontSize: 13 }}>من <input type="date" name="from" defaultValue={from} style={{ width: 150 }} /></label>
        <label className="row" style={{ fontSize: 13 }}>إلى <input type="date" name="to" defaultValue={to} style={{ width: 150 }} /></label>
        <select name="kind" defaultValue={sp.kind ?? ""} aria-label="النوع" style={{ width: 130 }}>
          <option value="">كل الأنواع</option>
          {Object.entries(MAINT_KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <button className="btn ghost" type="submit">عرض</button>
        <span className="meta">{doneRows?.length ?? 0} سجل · {money(doneCost)}</span>
        {filterQs({}) && <Link className="btn ghost sm" href="/maintenance">مسح الفلتر</Link>}
      </form>
      {doneRows?.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>#</th><th>التاريخ</th><th>الماكنة</th><th>النوع</th><th>الوصف</th><th>نفذها</th><th className="n">التوقف</th><th className="n">الكلفة</th></tr></thead>
            <tbody>
              {doneRows.map((r) => {
                const m = r.machine as { code: string; name: string };
                const who = (r.tech as { full_name: string } | null)?.full_name ?? (r.vendor as { name: string } | null)?.name ?? r.done_by;
                return (
                  <tr key={r.id}>
                    <td className="num">{edit ? <Link href={`/maintenance/${r.id}`}>{r.no ?? "—"}</Link> : r.no}</td>
                    <td className="num">{r.day}</td>
                    <td>{m.code}. {m.name}</td>
                    <td><Pill map={MAINT_KIND} value={r.kind} /></td>
                    <td style={{ whiteSpace: "normal", minWidth: 200 }}>{r.description}{r.cause ? <div className="meta">السبب: {r.cause}</div> : null}</td>
                    <td>{who}</td>
                    <td className="n num">{r.downtime_hours ? `${Number(r.downtime_hours)} س` : "—"}</td>
                    <td className="n num">{money(costOf.get(r.id) ?? r.cost)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ماكو صيانة منجزة بهالفترة.</div>
      )}
    </>
  );
}
