import Link from "next/link";
import { type PageProps } from "@/components/ui";
import { money } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

type Row = { id: string; name: string; revenue: number; cost: number; orders: number; open: number };

// ربح كل زبون: الإيراد (الفواتير ناقص الإشعارات الدائنة) ناقص كلفة أوامره اللي خلصت أو انفوترت
export default async function CustomerProfitPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : "";
  const db = await supabase();
  let iq = db.from("invoices").select("id, customer_id, order_id, currency, day").eq("cancelled", false);
  let cq = db.from("credit_notes").select("customer_id, amount, currency, day");
  if (year) {
    iq = iq.gte("day", `${year}-01-01`).lte("day", `${year}-12-31`);
    cq = cq.gte("day", `${year}-01-01`).lte("day", `${year}-12-31`);
  }
  const [{ data: customers }, { data: invs }, { data: cns }, { data: orders }, { data: settings }] = await Promise.all([
    db.from("customers").select("id, name"),
    iq,
    cq,
    db.from("work_orders").select("id, customer_id, status, created_at"),
    db.from("settings").select("usd_rate").eq("id", 1).maybeSingle(),
  ]);
  const rate = Number(settings?.usd_rate ?? 1500);
  const iqd = (v: unknown, cur: string) => (cur === "USD" ? Number(v ?? 0) * rate : Number(v ?? 0));
  const invIds = (invs ?? []).map((i) => i.id);
  const { data: tots } = invIds.length ? await db.from("invoice_totals").select("invoice_id, total").in("invoice_id", invIds) : { data: [] };
  const invoicedOrders = new Set((invs ?? []).map((i) => i.order_id).filter(Boolean));
  const counted = (orders ?? []).filter(
    (o) => o.customer_id && (invoicedOrders.has(o.id) || (["done", "delivered"].includes(o.status) && (!year || o.created_at.slice(0, 4) === year))),
  );
  const { data: costs } = counted.length ? await db.from("work_order_costs").select("order_id, cost_total, currency").in("order_id", counted.map((o) => o.id)) : { data: [] };

  const by = new Map<string, Row>((customers ?? []).map((c) => [c.id, { id: c.id, name: c.name, revenue: 0, cost: 0, orders: 0, open: 0 }]));
  const total = new Map((tots ?? []).map((t) => [t.invoice_id, Number(t.total)]));
  for (const i of invs ?? []) {
    const r = by.get(i.customer_id);
    if (r) r.revenue += iqd(total.get(i.id), i.currency);
  }
  for (const c of cns ?? []) {
    const r = by.get(c.customer_id);
    if (r) r.revenue -= iqd(c.amount, c.currency);
  }
  const costOf = new Map((costs ?? []).map((c) => [c.order_id, iqd(c.cost_total, c.currency)]));
  for (const o of counted) {
    const r = by.get(o.customer_id!);
    if (r) {
      r.cost += costOf.get(o.id) ?? 0;
      r.orders += 1;
    }
  }
  for (const o of orders ?? []) if (o.customer_id && !["done", "delivered", "cancelled"].includes(o.status) && !invoicedOrders.has(o.id)) by.get(o.customer_id)!.open += 1;
  const rows = [...by.values()].filter((r) => r.revenue || r.cost).sort((a, b) => b.revenue - b.cost - (a.revenue - a.cost));
  const R = rows.reduce((s, r) => s + r.revenue, 0);
  const C = rows.reduce((s, r) => s + r.cost, 0);
  const thisYear = new Date().getFullYear();

  return (
    <>
      <form className="bar" method="get">
        <h2>ربح كل زبون</h2>
        <select name="year" defaultValue={year} aria-label="السنة" style={{ maxWidth: 140 }}>
          <option value="">كل السنين</option>
          {[0, 1, 2, 3].map((k) => <option key={k} value={thisYear - k}>{thisYear - k}</option>)}
        </select>
        <button className="btn ghost sm" type="submit">عرض</button>
        <Link className="btn ghost sm" href="/projects">ربح المشاريع</Link>
      </form>
      <div className="kpis">
        <div className="kpi"><b>{money(R)}</b><span>الإيراد</span></div>
        <div className="kpi"><b>{money(C)}</b><span>كلفة الأوامر</span></div>
        <div className="kpi"><b className={R - C < 0 ? "tone-bad" : "tone-ok"}>{money(R - C)}</b><span>{R ? `الربح (${Math.round(((R - C) / R) * 100)}%)` : "الربح"}</span></div>
      </div>
      {!rows.length ? (
        <div className="empty">ماكو فواتير أو أوامر مخلصة مربوطة بزباين.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>الزبون</th><th className="n">أوامر</th><th className="n">الإيراد</th><th className="n">الكلفة</th><th className="n">الربح</th><th className="n">النسبة</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const p = r.revenue - r.cost;
                return (
                  <tr key={r.id}>
                    <td><Link href={`/sales/customers/${r.id}`}>{r.name}</Link>{r.open > 0 && <span className="meta"> · {r.open} أمر شغال</span>}</td>
                    <td className="n num">{r.orders}</td>
                    <td className="n num">{money(r.revenue)}</td>
                    <td className="n num">{money(r.cost)}</td>
                    <td className={`n num ${p < 0 ? "neg" : "pos"}`}>{money(p)}</td>
                    <td className={`n num ${p < 0 ? "neg" : ""}`}>{r.revenue ? `${Math.round((p / r.revenue) * 100)}%` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="meta">
        الكلفة من صفحة كل أمر: مواد مصروفة، ألواح مقصوصة، أجور، ساعات مكائن، كلف أخرى{" "}والشراء المباشر للأمر. تنحسب بس الأوامر اللي خلصت أو انفوترت، حتى الشغل اللي بعده ما يطلع خسارة. الدولار بسعر {money(rate)}.
      </p>
    </>
  );
}
