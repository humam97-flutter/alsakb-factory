import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { addDays, money, num, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { requestShortages } from "../actions";

const DAYS = 90;     // نحسب معدل الصرف من آخر 90 يوم
const SOON = 21;     // ننبه إذا المادة راح تخلص خلال 3 أسابيع

// إعادة الطلب: المواد اللي نزلت تحت الحد، أو راح تخلص قريباً حسب معدل صرفها، ويا الكمية المقترحة
export default async function ReorderPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const showAll = sp.all === "1";
  const since = addDays(today(), -DAYS);
  const db = await supabase();
  const [{ data: mats, error }, { data: issues }, { data: reqs }] = await Promise.all([
    db.from("materials").select("id, code, name, spec, unit, qty, min_qty, reorder_qty, unit_price, currency").order("name"),
    db.from("stock_moves").select("material_id, qty").eq("kind", "issue").gte("day", since).limit(10000),
    db.from("purchase_requests").select("material_id, qty, status").in("status", ["pending", "approved"]).not("material_id", "is", null),
  ]);
  if (error) return <div className="alert">{error.message}</div>;
  const used = new Map<string, number>();
  for (const m of issues ?? []) used.set(m.material_id, (used.get(m.material_id) ?? 0) + Number(m.qty));
  const onOrder = new Map<string, number>();
  for (const r of reqs ?? []) onOrder.set(r.material_id!, (onOrder.get(r.material_id!) ?? 0) + Number(r.qty ?? 0));

  const rows = (mats ?? [])
    .map((m) => {
      const qty = Number(m.qty);
      const min = m.min_qty !== null ? Number(m.min_qty) : null;
      const daily = Math.max(used.get(m.id) ?? 0, 0) / DAYS;
      const daysLeft = daily > 0 ? Math.floor(qty / daily) : null;
      const daysToMin = daily > 0 && min !== null ? Math.floor((qty - min) / daily) : null;
      const ordered = onOrder.get(m.id) ?? 0;
      const below = min !== null && qty <= min;
      const soon = !below && ((daysToMin !== null && daysToMin <= SOON) || (min === null && daysLeft !== null && daysLeft <= SOON));
      const target = Number(m.reorder_qty) || Math.max((min ?? 0) * 2 - qty, Math.ceil(daily * 30), 0);
      const suggest = Math.max(Math.ceil(target - ordered), 0);
      return { ...m, qty, min, daily, daysLeft, ordered, below, soon, suggest };
    })
    .filter((r) => showAll ? r.min !== null || r.daily > 0 : r.below || r.soon)
    .sort((a, b) => Number(b.below) - Number(a.below) || (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
  const below = rows.filter((r) => r.below).length;
  const soon = rows.filter((r) => r.soon).length;
  const value = rows.filter((r) => (r.below || r.soon) && !r.ordered && r.currency !== "USD").reduce((s, r) => s + r.suggest * Number(r.unit_price), 0);

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>إعادة الطلب</h2>
        <Link className="btn ghost sm" href={showAll ? "/stock/reorder" : "/stock/reorder?all=1"}>{showAll ? "اللي تحتاج طلب بس" : "كل المواد المتابعة"}</Link>
        <Link className="btn ghost sm" href="/purchases/requests">طلبات الشراء</Link>
      </div>
      <div className="kpis">
        <div className="kpi"><b className={below ? "tone-bad" : "tone-ok"}>{below}</b><span>تحت حد الطلب</span></div>
        <div className="kpi"><b className={soon ? "tone-warn" : "tone-ok"}>{soon}</b><span>راح توصل الحد خلال {SOON} يوم</span></div>
        {value > 0 && <div className="kpi"><b>{money(value)}</b><span>كلفة الطلب المقترح (تقريبي)</span></div>}
      </div>

      {!rows.length ? (
        <div className="empty">كل المواد فوق حد الطلب. حدد «حد الطلب» و«كمية الطلب» لكل مادة من صفحتها حتى تنتابع هنا.</div>
      ) : (
        <form action={requestShortages}>
          <input type="hidden" name="back" value="/stock/reorder" />
          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th></th><th>المادة</th><th className="n">الموجود</th><th className="n">حد الطلب</th><th className="n">الصرف بالشهر</th>
                  <th className="n">يكفي</th><th className="n">مطلوب سابقاً</th><th className="n">نطلب</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{!r.ordered && (r.below || r.soon) ? <input type="checkbox" name="material_id" value={r.id} defaultChecked aria-label="اختيار" /> : null}</td>
                    <td style={{ whiteSpace: "normal" }}>
                      <Link href={`/stock/${r.id}`}>{r.name}</Link>{r.spec ? ` · ${r.spec}` : ""}
                      {r.below ? <span className="pill tone-bad" style={{ marginInlineStart: 6 }}>تحت الحد</span> : r.soon ? <span className="pill tone-warn" style={{ marginInlineStart: 6 }}>قريب</span> : null}
                    </td>
                    <td className={`n num ${r.qty <= 0 ? "neg" : ""}`}>{num(r.qty)} {r.unit}</td>
                    <td className="n num">{r.min !== null ? num(r.min) : "—"}</td>
                    <td className="n num">{r.daily > 0 ? num(Math.round(r.daily * 30 * 10) / 10) : "—"}</td>
                    <td className="n num">{r.daysLeft !== null ? `${r.daysLeft} يوم` : "—"}</td>
                    <td className="n num">{r.ordered ? num(r.ordered) : "—"}</td>
                    <td className="n">
                      {!r.ordered && (r.below || r.soon) ? (
                        <input name={`qty_${r.id}`} type="number" step="any" inputMode="decimal" defaultValue={r.suggest || ""} aria-label={`كمية ${r.name}`} style={{ width: 100 }} />
                      ) : r.ordered ? <span className="meta">عليها طلب</span> : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.some((r) => !r.ordered && (r.below || r.soon)) && (
            <div className="actions"><button className="btn" type="submit">ارفع طلبات شراء للمختارة</button></div>
          )}
        </form>
      )}
      <p className="meta">
        «يكفي» محسوبة من معدل الصرف بآخر {DAYS} يوم. الكمية المقترحة هي «كمية الطلب» المحددة للمادة، وإذا ما محددة: لحد ضعف حد الطلب أو صرف شهر، ناقص اللي مطلوب سابقاً. الطلبات تروح للمدير للموافقة.
      </p>
    </>
  );
}
