import { Alert, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { addDays, money, num, today } from "@/lib/labels";
import { getStores } from "@/lib/stores";
import { supabase } from "@/lib/supabase/server";
import { requestShortages } from "../actions";

// قيمة المخزن حسب النوع، المواد الراكدة، والنواقص اللي تحتاج طلب شراء
export default async function StockReportPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const since = addDays(today(), -90);
  const [{ data: mats }, { data: recent }, { data: reqs }] = await Promise.all([
    db.from("materials").select("*"),
    db.from("stock_moves").select("material_id").eq("kind", "issue").gte("day", since),
    db.from("purchase_requests").select("material_id, status").in("status", ["pending", "approved"]),
  ]);
  const all = mats ?? [];
  const value = (m: { qty: number; unit_price: number }) => Number(m.qty) * Number(m.unit_price);
  const byKind = new Map<string, Record<string, number>>();
  for (const m of all) {
    const k = m.kind || "بدون نوع";
    const e = byKind.get(k) ?? {};
    e[m.currency] = (e[m.currency] ?? 0) + value(m);
    byKind.set(k, e);
  }
  const stores = await getStores();
  const storeTot = (sid: string, c: string) => all.filter((m) => m.store_id === sid && m.currency === c).reduce((s, m) => s + value(m), 0);
  const tot = (c: string) => all.filter((m) => m.currency === c).reduce((s, m) => s + value(m), 0);
  const moved = new Set((recent ?? []).map((r) => r.material_id));
  const idle = all.filter((m) => Number(m.qty) > 0 && !moved.has(m.id)).sort((a, b) => value(b) - value(a)).slice(0, 30);
  const reqd = new Map((reqs ?? []).map((r) => [r.material_id, r.status]));
  const low = all.filter((m) => m.min_qty !== null && Number(m.qty) <= Number(m.min_qty)).sort((a, b) => Number(a.qty) / (Number(a.min_qty) || 1) - Number(b.qty) / (Number(b.min_qty) || 1));
  const canReq = me.role !== "operator";
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>قيمة المخزن والنواقص</h2></div>
      <div className="kpis">
        <div className="kpi"><b>{money(tot("IQD"))}</b><span>قيمة المخزن (دينار)</span></div>
        <div className="kpi"><b>{money(tot("USD"), "USD")}</b><span>قيمة المخزن (دولار)</span></div>
        <div className="kpi"><b>{low.length}</b><span>مواد تحت حد الطلب</span></div>
        <div className="kpi"><b>{idle.length}</b><span>مواد ما انصرفت من 90 يوم</span></div>
      </div>
      {stores.length > 1 && (
        <div className="kpis">
          {stores.map((s) => <div key={s.id} className="kpi"><b>{money(storeTot(s.id, "IQD"))}</b><span>{s.name}{storeTot(s.id, "USD") ? ` + ${money(storeTot(s.id, "USD"), "USD")}` : ""}</span></div>)}
        </div>
      )}
      <p className="meta">القيمة = الرصيد × سعر الوحدة بالمخزن (المعدل المرجّح لأسعار الاستلام). ألواح الحديد بقسم القص مو داخلة هنا.</p>

      <h3 className="sec">النواقص</h3>
      {!low.length ? (
        <div className="empty">كل المواد فوق حد الطلب.</div>
      ) : (
        <form action={requestShortages}>
          <div className="tbl">
            <table>
              <thead><tr>{canReq && <th></th>}<th>الرمز</th><th>المادة</th><th className="n">الرصيد</th><th className="n">حد الطلب</th><th>طلب شراء</th></tr></thead>
              <tbody>
                {low.map((m) => (
                  <tr key={m.id}>
                    {canReq && <td><input type="checkbox" name="material_id" value={m.id} defaultChecked={!reqd.has(m.id)} disabled={reqd.has(m.id)} aria-label={`اطلب ${m.name}`} style={{ width: "auto" }} /></td>}
                    <td className="num">{m.code}</td>
                    <td>{[m.name, m.spec].filter(Boolean).join(" · ")}</td>
                    <td className={`n num ${Number(m.qty) <= 0 ? "neg" : ""}`}>{num(m.qty)} {m.unit}</td>
                    <td className="n num">{num(m.min_qty)}</td>
                    <td>{reqd.has(m.id) ? (reqd.get(m.id) === "approved" ? "موافق عليه" : "مرفوع، ينتظر الموافقة") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canReq && <div className="actions"><button className="btn" type="submit">ارفع طلبات شراء للمختارة</button><span className="meta">الكمية المقترحة: لحد ضعف حد الطلب، وتتعدل من صفحة الطلبات.</span></div>}
        </form>
      )}

      <h3 className="sec">القيمة حسب النوع</h3>
      <div className="tbl">
        <table>
          <thead><tr><th>النوع</th><th className="n">دينار</th><th className="n">دولار</th></tr></thead>
          <tbody>
            {[...byKind.entries()].sort((a, b) => (b[1].IQD ?? 0) - (a[1].IQD ?? 0)).map(([k, v]) => (
              <tr key={k}><td>{k}</td><td className="n num">{v.IQD ? money(v.IQD) : ""}</td><td className="n num">{v.USD ? money(v.USD, "USD") : ""}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="sec">مواد راكدة (ما انصرفت من 90 يوم)</h3>
      {!idle.length ? (
        <div className="empty">كل المواد تتحرك.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>الرمز</th><th>المادة</th><th className="n">الرصيد</th><th className="n">القيمة</th></tr></thead>
            <tbody>
              {idle.map((m) => (
                <tr key={m.id}><td className="num">{m.code}</td><td>{[m.name, m.spec].filter(Boolean).join(" · ")}</td><td className="n num">{num(m.qty)} {m.unit}</td><td className="n num">{money(value(m), m.currency)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
