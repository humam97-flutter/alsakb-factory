import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { MATREQ_STATUS, num } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { approveMaterialRequest, cancelMaterialRequest, rejectMaterialRequest } from "../actions";

export default async function RequestPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const [{ data: r }, { data: lines }] = await Promise.all([
    db.from("material_requests").select("*, order:work_orders(id, no, product), store:stores(name)").eq("id", id).maybeSingle(),
    db.from("material_request_lines").select("id, qty, issued_qty, material:materials(id, code, name, spec, unit, qty)").eq("request_id", id),
  ]);
  if (!r) notFound();
  const o = r.order as { id: string; no: number; product: string } | null;
  const keeper = can.stock(me.role);
  const pending = r.status === "pending";
  const rows = (lines ?? []).map((l) => ({ ...l, m: l.material as unknown as { id: string; code: string | null; name: string; spec: string | null; unit: string; qty: number } }));
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>طلب مواد #{r.no}</h2>
        <Pill map={MATREQ_STATUS} value={r.status} />
        {r.voucher_id && <Link className="btn ghost" href={`/stock/vouchers/${r.voucher_id}`}>سند الصرف</Link>}
      </div>
      <p className="meta">
        {(r.store as { name: string } | null)?.name}
        {o && <> · أمر العمل <Link href={`/orders/${o.id}`}>#{o.no} {o.product}</Link></>}
        {r.requester && <> · المستلم {r.requester}</>}
        {r.needed_by && <> · نحتاجها قبل {r.needed_by}</>}
        {r.note && <> · {r.note}</>}
      </p>
      {r.decision_note && <p className={r.status === "rejected" ? "alert" : "meta"}>ملاحظة أمين المخزن: {r.decision_note}</p>}

      <form action={approveMaterialRequest}>
        <input type="hidden" name="id" value={r.id} />
        <div className="tbl">
          <table>
            <thead><tr><th>الرمز</th><th>المادة</th><th className="n">المطلوب</th><th className="n">الموجود بالمخزن</th><th className="n">{pending && keeper ? "يصرف" : "انصرف"}</th></tr></thead>
            <tbody>
              {rows.map((l) => {
                const short = Number(l.m.qty) < Number(l.qty);
                return (
                  <tr key={l.id}>
                    <td className="num">{l.m.code}</td>
                    <td>{[l.m.name, l.m.spec].filter(Boolean).join(" · ")}</td>
                    <td className="n"><span className="num">{num(l.qty)}</span> {l.m.unit}</td>
                    <td className={`n ${short ? "neg" : ""}`}><span className="num">{num(l.m.qty)}</span>{short && " (ما يكفي)"}</td>
                    <td className="n">
                      {pending && keeper ? (
                        <input type="number" step="any" min="0" max={Number(l.m.qty)} name={`qty_${l.id}`} defaultValue={Math.min(Number(l.qty), Math.max(Number(l.m.qty), 0))} style={{ maxWidth: 120 }} aria-label={`كمية ${l.m.name}`} />
                      ) : (
                        <span className="num">{l.issued_qty === null ? "—" : num(l.issued_qty)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pending && keeper && (
          <div className="panel" style={{ marginTop: 12 }}>
            <div className="fields"><label className="full">ملاحظة (للرفض لازم تكتب السبب)<input name="decision_note" /></label></div>
            <div className="actions">
              <button className="btn" type="submit">موافقة وصرف</button>
              <button className="btn danger" type="submit" formAction={rejectMaterialRequest}>رفض</button>
            </div>
          </div>
        )}
      </form>
      {pending && !keeper && r.created_by === me.id && (
        <form action={cancelMaterialRequest} className="actions">
          <input type="hidden" name="id" value={r.id} />
          <button className="btn ghost" type="submit">إلغاء الطلب</button>
        </form>
      )}
      {pending && !keeper && <p className="meta">الطلب عند أمين المخزن. لما يوافق تنصرف المواد ويطلع سند صرف.</p>}
    </>
  );
}
