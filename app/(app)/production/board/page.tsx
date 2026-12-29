import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { ORDER_STATUS, PRIORITY, today } from "@/lib/labels";
import { weightProgress } from "@/lib/planning";
import { supabase } from "@/lib/supabase/server";

const COLS = ["new", "in_progress", "on_hold", "done"] as const;
const PRI = { urgent: 0, high: 1, normal: 2 } as Record<string, number>;

// لوحة الأوامر (كانبان) حسب الحالة، مثل لوحات Odoo و Katana
export default async function OrdersBoard({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const t = today();
  const db = await supabase();
  const [{ data: orders }, { data: live }] = await Promise.all([
    db.from("work_orders")
      .select("id, no, product, client, status, priority, due_date, qty, unit, hold_reason, owner:workers(full_name), stages:work_order_stages(name, status, progress, weight_pct, position, plan_end)")
      .in("status", [...COLS])
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(400),
    db.from("stage_time_logs").select("order_id").is("ended_at", null),
  ]);
  const running = new Set((live ?? []).map((l) => l.order_id));
  const q = (sp.q ?? "").trim();
  const list = (orders ?? [])
    .filter((o) => (sp.f === "late" ? o.due_date && o.due_date < t && o.status !== "done" : sp.f === "hold" ? o.status === "on_hold" : sp.f === "urgent" ? o.priority !== "normal" : true))
    .filter((o) => !q || `${o.no} ${o.product} ${o.client ?? ""}`.includes(q))
    .sort((a, b) => (PRI[a.priority] ?? 2) - (PRI[b.priority] ?? 2) || String(a.due_date ?? "9").localeCompare(String(b.due_date ?? "9")));
  const filters: [string, string][] = [["", "الكل"], ["late", "المتأخرة"], ["urgent", "العاجلة"], ["hold", "المتوقفة"]];

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <form className="bar" method="get">
        <h2>لوحة الأوامر</h2>
        {sp.f && <input type="hidden" name="f" value={sp.f} />}
        <input name="q" type="search" placeholder="رقم، منتج أو زبون" defaultValue={q} aria-label="بحث" />
        <nav className="checks floor-tabs" aria-label="فلتر" style={{ margin: 0 }}>
          {filters.map(([k, l]) => <Link key={k} href={k ? `/production/board?f=${k}` : "/production/board"} className={(sp.f ?? "") === k ? "on" : ""}>{l}</Link>)}
        </nav>
        {can.production(me.role) && <Link className="btn" href="/orders/new">+ أمر عمل</Link>}
      </form>
      <div className="kanban">
        {COLS.map((c) => {
          const items = list.filter((o) => o.status === c);
          return (
            <section key={c} className="col" aria-label={ORDER_STATUS[c].label}>
              <h3><span>{ORDER_STATUS[c].label}</span><span className="num meta">{items.length}</span></h3>
              {items.map((o) => {
                const st = ((o.stages ?? []) as { name: string; status: string; progress: number; weight_pct: number | null; position: number; plan_end: string | null }[]).sort((a, b) => a.position - b.position);
                const cur = st.find((s) => s.status === "working") ?? st.find((s) => s.status !== "done");
                const prog = weightProgress(st);
                const late = o.due_date && o.due_date < t && c !== "done";
                return (
                  <Link key={o.id} href={`/orders/${o.id}`} className={`card s-${late ? "bad" : ORDER_STATUS[c].tone}`}>
                    <div className="row between">
                      <span className="t">#{o.no} · {o.product}</span>
                      {o.priority !== "normal" && <Pill map={PRIORITY} value={o.priority} />}
                    </div>
                    {o.client && <div className="meta">{o.client}</div>}
                    <div className="fc-prog"><div className="prog"><i style={{ width: `${prog}%` }} /></div><b className="num" style={{ fontSize: 13 }}>{prog}%</b></div>
                    <div className="meta">
                      {cur && <span>{cur.status === "working" ? "بمرحلة" : "التالي"}: {cur.name}</span>}
                      {running.has(o.id) && <span className="pill tone-warn">⏱ شغال</span>}
                    </div>
                    {o.status === "on_hold" && o.hold_reason && <div className="meta tone-bad">⏸ {o.hold_reason}</div>}
                    {o.due_date && <div className="meta">التسليم <span className="num">{o.due_date}</span> {late && <b className="tone-bad">متأخر</b>}</div>}
                  </Link>
                );
              })}
              {!items.length && <p className="meta">لا شي</p>}
            </section>
          );
        })}
      </div>
    </>
  );
}
