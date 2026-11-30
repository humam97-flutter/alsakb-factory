import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { VOUCHER_KIND } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

export default async function VouchersPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  let q = db.from("stock_vouchers").select("id, no, kind, day, person, note, order:work_orders(id, no, product), supplier:suppliers(name), store:stores(name), moves:stock_moves(count)").order("no", { ascending: false }).limit(200);
  if (sp.kind && VOUCHER_KIND[sp.kind]) q = q.eq("kind", sp.kind);
  const { data, error } = await q;
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0020 بالأول. ({error.message})</div>;
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>سندات المخزن</h2>
        {can.stock(me.role) && (
          <>
            <Link className="btn" href="/stock/vouchers/new?kind=issue">+ سند صرف</Link>
            <Link className="btn ghost" href="/stock/vouchers/new?kind=receive">+ سند استلام</Link>
            <Link className="btn ghost" href="/stock/vouchers/new?kind=return">+ سند إرجاع</Link>
          </>
        )}
      </div>
      <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        <Link className={`btn sm ${!sp.kind ? "" : "ghost"}`} href="/stock/vouchers">الكل</Link>
        {Object.entries(VOUCHER_KIND).map(([k, v]) => <Link key={k} className={`btn sm ${sp.kind === k ? "" : "ghost"}`} href={`/stock/vouchers?kind=${k}`}>{v.label}</Link>)}
      </div>
      {!data?.length ? (
        <div className="empty">ماكو سندات بعد. كل سند صرف أو استلام أو إرجاع أو جرد ينحفظ هنا برقم ويتطبع.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>رقم</th><th>النوع</th><th>التاريخ</th><th>المخزن</th><th>أمر العمل / المورد</th><th>الشخص</th><th className="n">البنود</th><th>ملاحظة</th></tr></thead>
            <tbody>
              {data.map((v) => {
                const o = v.order as unknown as { id: string; no: number; product: string } | null;
                const s = v.supplier as unknown as { name: string } | null;
                const cnt = (v.moves as unknown as { count: number }[])?.[0]?.count ?? 0;
                return (
                  <tr key={v.id}>
                    <td className="num"><Link href={`/stock/vouchers/${v.id}`}>#{v.no}</Link></td>
                    <td><Pill map={VOUCHER_KIND} value={v.kind} /></td>
                    <td className="num">{v.day}</td>
                    <td>{(v.store as unknown as { name: string } | null)?.name}</td>
                    <td>{o ? <Link href={`/orders/${o.id}`}>#{o.no} · {o.product}</Link> : s?.name ?? "—"}</td>
                    <td>{v.person}</td>
                    <td className="n num">{cnt}</td>
                    <td>{v.note}</td>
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
