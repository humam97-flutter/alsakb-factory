import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { MATREQ_STATUS } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

export default async function RequestsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const status = sp.status && MATREQ_STATUS[sp.status] ? sp.status : "";
  let q = db
    .from("material_requests")
    .select("id, no, status, created_at, needed_by, requester, note, created_by, order:work_orders(id, no, product), store:stores(name), lines:material_request_lines(count)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0021 بالأول. ({error.message})</div>;
  const rows = [...(data ?? [])].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));
  const pending = rows.filter((r) => r.status === "pending").length;
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>طلبات المواد</h2>
        <Link className="btn" href="/stock/requests/new">+ طلب مواد</Link>
      </div>
      <p className="meta" style={{ marginTop: -6 }}>
        أي قسم يطلب مواد من المخزن، وأمين المخزن يوافق ويصرف (ممكن أقل من المطلوب) أو يرفض ويكتب السبب. الصرف يطلع سند صرف مطبوع.
        {can.stock(me.role) && pending > 0 && <b> عندك {pending} طلب ينتظر موافقتك.</b>}
      </p>
      <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        <Link className={`btn sm ${!status ? "" : "ghost"}`} href="/stock/requests">الكل</Link>
        {Object.entries(MATREQ_STATUS).map(([k, v]) => <Link key={k} className={`btn sm ${status === k ? "" : "ghost"}`} href={`/stock/requests?status=${k}`}>{v.label}</Link>)}
      </div>
      {!rows.length ? (
        <div className="empty">ماكو طلبات.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>رقم</th><th>الحالة</th><th>التاريخ</th><th>المخزن</th><th>أمر العمل</th><th>المستلم</th><th className="n">البنود</th><th>نحتاجها قبل</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const o = r.order as unknown as { id: string; no: number; product: string } | null;
                return (
                  <tr key={r.id}>
                    <td className="num"><Link href={`/stock/requests/${r.id}`}>#{r.no}</Link></td>
                    <td><Pill map={MATREQ_STATUS} value={r.status} /></td>
                    <td className="num">{r.created_at.slice(0, 10)}</td>
                    <td>{(r.store as unknown as { name: string } | null)?.name}</td>
                    <td>{o ? `#${o.no} · ${o.product}` : "—"}</td>
                    <td>{r.requester}</td>
                    <td className="n num">{(r.lines as unknown as { count: number }[])?.[0]?.count ?? 0}</td>
                    <td className="num">{r.needed_by}</td>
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
