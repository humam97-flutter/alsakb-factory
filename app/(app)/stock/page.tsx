import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { ASSET_CATEGORY, ASSET_STATUS, money, MOVE, num } from "@/lib/labels";
import { waLink } from "@/lib/share";
import { getStores } from "@/lib/stores";
import { supabase } from "@/lib/supabase/server";
import { deleteMove } from "./actions";

export default async function StockPage({ searchParams }: PageProps) {
  const { q, error, ok, store } = await searchParams;
  const stores = await getStores();
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const me = await getMe();
  const edit = can.stock(me.role);
  const db = await supabase();
  let mq = db.from("materials").select("*").order("name");
  if (store && storeName.has(store)) mq = mq.eq("store_id", store);
  if (q) mq = mq.or(`name.ilike.%${q}%,spec.ilike.%${q}%,kind.ilike.%${q}%,code.ilike.%${q}%`);
  const [{ data: materials }, { data: moves }] = await Promise.all([
    mq,
    db
      .from("stock_moves")
      .select("id, day, kind, qty, unit_price, note, material:materials(name, unit, currency), order:work_orders(id, no)")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  // مخزن الأدوات: نعرض بيه الأصول (العدد والمعدات) المحفوظة بيه
  const cur = stores.find((s) => s.id === store);
  const { data: assets } = cur?.kind === "tools"
    ? await db.from("assets").select("id, code, name, category, status, custodian, location, serial_no").eq("store_id", store!).in("status", ["active", "repair"]).order("name")
    : { data: null };
  const low = (m: { qty: number; min_qty: number | null }) => m.min_qty !== null && Number(m.qty) <= Number(m.min_qty);
  const sorted = [...(materials ?? [])].sort((a, b) => Number(low(b)) - Number(low(a)));

  return (
    <>
      <Alert error={error} ok={ok} />
      <form className="bar" method="get">
        <h2>المخزن</h2>
        <input name="q" type="search" placeholder="بحث بالرمز أو الاسم أو القياس" defaultValue={q} aria-label="بحث" />
        {edit && (
          <>
            <Link className="btn ghost" href="/stock/vouchers/new?kind=issue">سند صرف</Link>
            <Link className="btn ghost" href="/stock/vouchers/new?kind=receive">سند استلام</Link>
            <Link className="btn ghost" href="/stock/vouchers/new?kind=return">إرجاع</Link>
            <Link className="btn" href={`/stock/new${store ? `?store=${store}` : ""}`}>+ مادة</Link>
          </>
        )}
        {!edit && <Link className="btn" href="/stock/requests/new">+ طلب مواد</Link>}
        <a className="btn ghost sm" href="/export/stock">Excel</a>
        <a className="btn ghost sm" href="/export/moves">Excel الحركات</a>
        {sorted.some(low) && (
          <a
            className="btn ghost sm"
            target="_blank"
            rel="noopener"
            href={waLink(
              null,
              "معمل السكب الحديدي: مواد تحت حد الطلب\n" +
                sorted.filter(low).map((m) => `- ${m.name}${m.spec ? " " + m.spec : ""}: باقي ${num(m.qty)} ${m.unit}`).join("\n"),
            )}
          >
            إرسال النواقص بالواتساب
          </a>
        )}
      </form>
      {stores.length > 1 && (
        <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
          <Link className={`btn sm ${!store ? "" : "ghost"}`} href={`/stock${q ? `?q=${encodeURIComponent(q)}` : ""}`}>كل المخازن</Link>
          {stores.map((s) => (
            <Link key={s.id} className={`btn sm ${store === s.id ? "" : "ghost"}`} href={`/stock?store=${s.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`}>{s.name}</Link>
          ))}
        </div>
      )}
      {!sorted.length ? (
        <div className="empty">لا توجد مواد مسجلة.{edit && " اضغط «+ مادة» لإضافة أول مادة مع رصيدها الحالي."}</div>
      ) : (
        <div className="tbl">
          <table>
            <thead>
              <tr>
                <th>الرمز</th>
                <th>المادة</th>
                <th>النوع</th>
                {!store && stores.length > 1 && <th>المخزن</th>}
                <th>القياس</th>
                <th className="n">الرصيد</th>
                <th className="n">حد الطلب</th>
                <th className="n">سعر الوحدة</th>
                <th>المكان</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((m) => (
                <tr key={m.id}>
                  <td className="num">{m.code}</td>
                  <td>{edit ? <Link href={`/stock/${m.id}`}>{m.name}</Link> : m.name}</td>
                  <td>{m.kind}</td>
                  {!store && stores.length > 1 && <td>{storeName.get(m.store_id)}</td>}
                  <td>{[m.grade, m.spec].filter(Boolean).join(" · ")}</td>
                  <td className={`n num ${low(m) ? "neg" : ""}`}>
                    {num(m.qty)} {m.unit} {low(m) && <span className="pill tone-bad">اطلب</span>}
                  </td>
                  <td className="n num">{num(m.min_qty)}</td>
                  <td className="n num">{money(m.unit_price, m.currency)}</td>
                  <td>{m.location}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {cur?.kind === "tools" && (
        <>
          <h3 className="sec">الأصول والعدد بهذا المخزن</h3>
          {!assets?.length ? (
            <div className="empty">ماكو أصول مربوطة بهذا المخزن. من صفحة الأصول اختار المخزن لكل عدة أو معدة.</div>
          ) : (
            <div className="tbl">
              <table>
                <thead><tr><th>الرمز</th><th>الأصل</th><th>الصنف</th><th>الرقم التسلسلي</th><th>بعهدة</th><th>المكان</th><th>الحالة</th></tr></thead>
                <tbody>
                  {assets.map((a) => (
                    <tr key={a.id}>
                      <td className="num">{can.finance(me.role) ? <Link href={`/assets/${a.id}`}>{a.code}</Link> : a.code}</td>
                      <td>{a.name}</td>
                      <td>{ASSET_CATEGORY[a.category]}</td>
                      <td className="num">{a.serial_no}</td>
                      <td>{a.custodian}</td>
                      <td>{a.location}</td>
                      <td><Pill map={ASSET_STATUS} value={a.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <h3 className="sec">آخر حركات المخزن</h3>
      {!moves?.length ? (
        <div className="empty">كل صرف أو استلام أو جرد يظهر هنا.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>الحركة</th>
                <th>المادة</th>
                <th className="n">الكمية</th>
                <th>أمر العمل</th>
                <th>ملاحظة</th>
                {edit && <th></th>}
              </tr>
            </thead>
            <tbody>
              {moves.map((mv) => {
                const mat = mv.material as unknown as { name: string; unit: string } | null;
                const order = mv.order as unknown as { id: string; no: number } | null;
                return (
                  <tr key={mv.id}>
                    <td className="num">{mv.day}</td>
                    <td><Pill map={MOVE} value={mv.kind} /></td>
                    <td>{mat?.name}</td>
                    <td className="n num">{num(mv.qty)} {mat?.unit}</td>
                    <td>{order ? <Link href={`/orders/${order.id}`}>#{order.no}</Link> : "—"}</td>
                    <td>{mv.note}</td>
                    {edit && (
                      <td>
                        <form action={deleteMove}>
                          <input type="hidden" name="id" value={mv.id} />
                          <button className="btn ghost sm" type="submit" aria-label="حذف الحركة">×</button>
                        </form>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
