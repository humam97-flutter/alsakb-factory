import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { money, num, PURCHASE_KIND, REQUEST_STATUS } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteRequest } from "../../actions";
import { RequestStatusButtons } from "../status-buttons";

type Mat = { id: string; name: string; spec: string | null; qty: number; min_qty: number | null; unit: string };
type LastBuy = { qty: number; unit: string | null; unit_price: number; invoice: { id: string; no: number; day: string; currency: string; supplier: { name: string } | null } | null };

// تفاصيل طلب شراء واحد: شنو المطلوب، كم موجود بالمخزن، آخر أسعار شراء، والموافقة
export default async function PurchaseRequestPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getMe();
  const approve = can.finance(me.role);
  const db = await supabase();
  const { data: r } = await db
    .from("purchase_requests")
    .select("*, material:materials(id, name, spec, qty, min_qty, unit), supplier:suppliers(id, name), order:work_orders(id, no, product)")
    .eq("id", id)
    .maybeSingle();
  if (!r) notFound();
  const m = r.material as unknown as Mat | null;
  const o = r.order as unknown as { id: string; no: number; product: string } | null;
  const sup = r.supplier as unknown as { id: string; name: string } | null;
  const [{ data: person }, { data: last }] = await Promise.all([
    r.created_by ? db.from("profiles").select("full_name").eq("id", r.created_by).maybeSingle() : Promise.resolve({ data: null }),
    m
      ? db
          .from("purchase_lines")
          .select("qty, unit, unit_price, invoice:purchase_invoices(id, no, day, currency, supplier:suppliers(name))")
          .eq("material_id", m.id)
          .order("id", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: null }),
  ]);
  const buys = ((last ?? []) as unknown as LastBuy[])
    .filter((b) => b.invoice)
    .sort((a, b) => b.invoice!.day.localeCompare(a.invoice!.day))
    .slice(0, 5);
  const kind = PURCHASE_KIND[r.kind];
  const short = m && r.qty ? Number(m.qty) < Number(r.qty) : false;
  const mine = r.created_by === me.id && r.status === "pending";

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>طلب شراء</h2>
        <Pill map={REQUEST_STATUS} value={r.status} />
        {kind && <span className={`pill tone-${kind.tone}`}>{kind.label}</span>}
      </div>

      <div className="panel">
        <div className="tbl" data-plain>
          <table>
            <tbody>
              <tr><th>المطلوب</th><td style={{ whiteSpace: "normal" }}><b>{r.description}</b></td></tr>
              <tr><th>الكمية</th><td className="num">{r.qty ? `${num(r.qty)} ${r.unit ?? ""}` : "—"}</td></tr>
              {m && (
                <tr>
                  <th>الموجود بالمخزن</th>
                  <td>
                    <span className={`num ${short ? "neg" : ""}`}>{num(m.qty)} {m.unit}</span>
                    {m.min_qty !== null && <span className="meta"> · حد الطلب {num(m.min_qty)}</span>}
                    {" "}<Link href={`/stock/${m.id}`}>كارت المادة</Link>
                  </td>
                </tr>
              )}
              {o && <tr><th>أمر العمل</th><td><Link href={`/orders/${o.id}`}>#{o.no} · {o.product}</Link></td></tr>}
              <tr><th>نحتاجه قبل</th><td className="num">{r.needed_by ?? "—"}</td></tr>
              <tr><th>مورد مقترح</th><td>{sup ? <Link href={`/purchases/suppliers/${sup.id}`}>{sup.name}</Link> : "—"}</td></tr>
              <tr><th>طلبه</th><td>{person?.full_name ?? "—"} <span className="meta num">· {r.created_at.slice(0, 10)}</span></td></tr>
              {r.note && <tr><th>ملاحظة</th><td style={{ whiteSpace: "pre-wrap" }}>{r.note}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {approve && (
        <div className="panel" style={{ marginTop: 12 }}>
          <b>الموافقة</b>
          <div className="row" style={{ marginTop: 8, gap: 8, flexWrap: "wrap" }}>
            <RequestStatusButtons id={r.id} status={r.status} back={`/purchases/requests/${r.id}`} />
            {r.status === "approved" && (
              <Link
                className="btn sm"
                href={`/purchases/invoices/new?kind=${r.kind}${r.order_id ? `&order=${r.order_id}` : ""}${r.supplier_id ? `&supplier=${r.supplier_id}` : ""}`}
              >
                سوّي فاتورة شراء
              </Link>
            )}
          </div>
        </div>
      )}

      {buys.length > 0 && (
        <>
          <h3 className="sec">آخر مرات انشترت هاي المادة</h3>
          <div className="tbl">
            <table>
              <thead><tr><th>التاريخ</th><th>الفاتورة</th><th>المورد</th><th className="n">الكمية</th><th className="n">سعر الوحدة</th></tr></thead>
              <tbody>
                {buys.map((b, i) => (
                  <tr key={i}>
                    <td className="num">{b.invoice!.day}</td>
                    <td><Link href={`/purchases/invoices/${b.invoice!.id}`}>#{b.invoice!.no}</Link></td>
                    <td>{b.invoice!.supplier?.name}</td>
                    <td className="n num">{num(b.qty)} {b.unit ?? ""}</td>
                    <td className="n num">{money(b.unit_price, b.invoice!.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {(mine || me.role === "manager") && (
        <form action={deleteRequest} style={{ marginTop: 16 }}>
          <input type="hidden" name="id" value={r.id} />
          <input type="hidden" name="back" value="/purchases/requests" />
          <button className="btn ghost sm danger" type="submit">حذف الطلب</button>
        </form>
      )}
    </>
  );
}
