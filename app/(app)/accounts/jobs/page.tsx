import Link from "next/link";
import { type PageProps } from "@/components/ui";
import { money, ORDER_STATUS } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

const SCOPE: Record<string, { label: string; statuses: string[] }> = {
  open: { label: "الشغالة", statuses: ["new", "in_progress", "on_hold"] },
  done: { label: "المخلصة", statuses: ["done", "delivered"] },
  all: { label: "الكل", statuses: ["new", "in_progress", "on_hold", "done", "delivered"] },
};

type Row = {
  id: string; no: number; product: string; client: string; status: string; currency: string;
  price: number; budget: number | null; actual: number; material: number; labor: number; laborAuto: boolean; other: number;
};

// كلفة أوامر الشغل: المقدّر مقابل الفعلي لكل الأوامر بشاشة وحدة، حتى تعرف وين تربح ووين تخسر
export default async function JobCostingPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const scope = sp.scope && SCOPE[sp.scope] ? sp.scope : "open";
  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : "";
  const db = await supabase();
  let oq = db.from("work_orders").select("id, no, product, client, status, created_at, customer:customers(name)").in("status", SCOPE[scope].statuses);
  if (year) oq = oq.gte("created_at", `${year}-01-01`).lt("created_at", `${Number(year) + 1}-01-01`);
  const [{ data: orders, error }, { data: ests }, { data: wages }, { data: settings }] = await Promise.all([
    oq.order("no", { ascending: false }).limit(500),
    db.from("estimates").select("id, no, order_id, currency").not("order_id", "is", null),
    db.from("worker_wages").select("worker_id, daily_wage, currency"),
    db.from("settings").select("usd_rate, shift_hours").eq("id", 1).maybeSingle(),
  ]);
  // الكلف والمراحل للأوامر المعروضة بس، على دفعات حتى ما يطول الرابط
  const ids = (orders ?? []).map((o) => o.id);
  const chunks = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  const estIds = (ests ?? []).filter((e) => ids.includes(e.order_id!)).map((e) => e.id);
  const [costParts, stageParts, { data: totals }] = await Promise.all([
    Promise.all(chunks.map((c) => db.from("work_order_costs").select("*").in("order_id", c))),
    Promise.all(chunks.map((c) => db.from("work_order_stages").select("order_id, hours, worker_id").in("order_id", c).not("hours", "is", null).not("worker_id", "is", null))),
    estIds.length ? db.from("estimate_totals").select("estimate_id, direct").in("estimate_id", estIds.slice(0, 300)) : Promise.resolve({ data: [] as { estimate_id: string; direct: number }[] }),
  ]);
  const costs = costParts.flatMap((r) => r.data ?? []);
  const stages = stageParts.flatMap((r) => r.data ?? []);
  if (error) return <div className="alert">{error.message}</div>;
  const rate = Number(settings?.usd_rate ?? 1500);
  const shift = Number(settings?.shift_hours ?? 8) || 8;
  const conv = (v: number, from: string, to: string) => (from === to ? v : from === "USD" ? v * rate : v / rate);
  const costOf = new Map(costs.map((c) => [c.order_id, c]));
  const directOf = new Map((totals ?? []).map((t) => [t.estimate_id, Number(t.direct)]));
  const estOf = new Map<string, { id: string; no: number; direct: number; currency: string }>();
  for (const e of ests ?? []) if (e.order_id && !estOf.has(e.order_id)) estOf.set(e.order_id, { id: e.id, no: e.no, direct: directOf.get(e.id) ?? 0, currency: e.currency });
  // الأجور من ساعات المراحل × أجر ساعة العامل، إذا ما مسجلة يدوي بالأمر
  const wageOf = new Map((wages ?? []).map((w) => [w.worker_id, { hour: Number(w.daily_wage) / shift, currency: w.currency }]));
  const autoLabor = new Map<string, number>();
  for (const s of stages) {
    const w = wageOf.get(s.worker_id!);
    if (!w) continue;
    autoLabor.set(s.order_id, (autoLabor.get(s.order_id) ?? 0) + conv(Number(s.hours) * w.hour, w.currency, "IQD"));
  }

  const rows: Row[] = [];
  for (const o of orders ?? []) {
    const c = costOf.get(o.id);
    if (!c) continue;
    const cur = c.currency as string;
    const manualLabor = Number(c.cost_labor);
    const auto = conv(autoLabor.get(o.id) ?? 0, "IQD", cur);
    const labor = manualLabor > 0 ? manualLabor : auto;
    const actual = Number(c.cost_total) + (manualLabor > 0 ? 0 : auto);
    const e = estOf.get(o.id);
    rows.push({
      id: o.id, no: o.no, product: o.product, client: (o.customer as unknown as { name: string } | null)?.name ?? o.client ?? "", status: o.status, currency: cur,
      price: Number(c.price ?? 0), budget: e ? conv(e.direct, e.currency, cur) : null, actual,
      material: Number(c.cost_material) + Number(c.cost_direct ?? 0), labor, laborAuto: manualLabor <= 0 && auto > 0,
      other: Number(c.cost_machine) + Number(c.cost_machine_hours) + Number(c.cost_other),
    });
  }
  const iqd = (v: number, cur: string) => conv(v, cur, "IQD");
  const over = rows.filter((r) => r.budget !== null && r.budget > 0 && r.actual > r.budget);
  const losing = rows.filter((r) => r.price > 0 && r.actual > r.price);
  const near = rows.filter((r) => r.price > 0 && r.actual <= r.price && r.actual > r.price * 0.9 && SCOPE.open.statuses.includes(r.status));
  const P = rows.reduce((s, r) => s + iqd(r.price, r.currency), 0);
  const A = rows.reduce((s, r) => s + iqd(r.actual, r.currency), 0);
  const variance = (r: Row) => (r.budget ? (r.actual - r.budget) / r.budget : 0);
  const sorted = [...rows].sort((a, b) => {
    const la = a.price > 0 ? (a.actual - a.price) / a.price : -1, lb = b.price > 0 ? (b.actual - b.price) / b.price : -1;
    return variance(b) - variance(a) || lb - la;
  });
  const thisYear = new Date().getFullYear();

  return (
    <>
      <form className="bar" method="get">
        <h2>كلفة أوامر الشغل</h2>
        <span className="seg">
          {Object.entries(SCOPE).map(([k, v]) => (
            <button key={k} type="submit" name="scope" value={k} aria-pressed={k === scope} className="tone-info">{v.label}</button>
          ))}
        </span>
        <select name="year" defaultValue={year} aria-label="السنة" style={{ maxWidth: 130 }}>
          <option value="">كل السنين</option>
          {[0, 1, 2, 3].map((k) => <option key={k} value={thisYear - k}>{thisYear - k}</option>)}
        </select>
      </form>
      <div className="kpis">
        <div className="kpi"><b>{rows.length}</b><span>أمر</span></div>
        <div className="kpi"><b>{money(P)}</b><span>قيمة البيع</span></div>
        <div className="kpi"><b>{money(A)}</b><span>الكلفة الفعلية لحد الآن</span></div>
        <div className="kpi"><b className={over.length ? "tone-bad" : "tone-ok"}>{over.length}</b><span>عبرت التقدير</span></div>
        <div className="kpi"><b className={losing.length ? "tone-bad" : "tone-ok"}>{losing.length}</b><span>كلفتها أكثر من سعرها</span></div>
        {scope !== "done" && <div className="kpi"><b className={near.length ? "tone-warn" : "tone-ok"}>{near.length}</b><span>شغالة وقربت توصل سعرها (+90%)</span></div>}
      </div>

      {!rows.length ? (
        <div className="empty">ماكو أوامر بيها سعر أو كلف. السعر والكلف تنضاف من «تعديل» بصفحة الأمر.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead>
              <tr>
                <th>الأمر</th><th>الحالة</th>
                <th className="n">مواد</th><th className="n">أجور</th><th className="n">مكائن وأخرى</th>
                <th className="n">الفعلي</th><th className="n">المقدّر</th><th className="n">الفرق</th>
                <th className="n">سعر البيع</th><th className="n">الربح</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => {
                const diff = r.budget !== null ? r.actual - r.budget : null;
                const profit = r.price > 0 ? r.price - r.actual : null;
                return (
                  <tr key={r.id}>
                    <td style={{ whiteSpace: "normal" }}>
                      <Link href={`/orders/${r.id}`}>#{r.no}</Link> {r.product}
                      {r.client && <span className="meta"> · {r.client}</span>}
                    </td>
                    <td><span className={`pill tone-${ORDER_STATUS[r.status]?.tone}`}>{ORDER_STATUS[r.status]?.label}</span></td>
                    <td className="n num">{money(r.material, r.currency)}</td>
                    <td className="n num">{money(r.labor, r.currency)}{r.laborAuto && <span className="meta" title="من ساعات المراحل × أجر العامل"> *</span>}</td>
                    <td className="n num">{money(r.other, r.currency)}</td>
                    <td className="n num"><b>{money(r.actual, r.currency)}</b></td>
                    <td className="n num">{r.budget !== null ? money(r.budget, r.currency) : <span className="meta">—</span>}</td>
                    <td className={`n num ${diff !== null && diff > 0 ? "neg" : "pos"}`}>
                      {diff !== null && r.budget ? `${diff > 0 ? "+" : ""}${Math.round((diff / r.budget) * 100)}%` : ""}
                    </td>
                    <td className="n num">{r.price ? money(r.price, r.currency) : <span className="meta">—</span>}</td>
                    <td className={`n num ${profit !== null && profit < 0 ? "neg" : "pos"}`}>
                      {profit !== null ? `${money(profit, r.currency)} (${Math.round((profit / r.price) * 100)}%)` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="meta">
        الفعلي يتجمع وحده من صرف المخزن والألواح المقصوصة والمشتريات المباشرة للأمر وساعات المكائن والكلف المسجلة بالأمر. المقدّر من «التسعير التقديري» المربوط بالأمر (الكلفة المباشرة قبل المصاريف العامة والربح).
        * الأجور محسوبة من ساعات كل مرحلة × أجر ساعة العامل المنفذ (اليومية ÷ {shift} ساعات)، إذا ما مسجلة يدوي بالأمر. الأوامر الأسوأ تطلع فوق.
      </p>
    </>
  );
}
