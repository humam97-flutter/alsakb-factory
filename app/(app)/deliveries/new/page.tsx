import Link from "next/link";
import { Alert, Input, Select, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { LINE_UNITS, num, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { saveDelivery } from "../actions";

const ROWS = 8;
type Pre = { description: string; qty: number | null; unit: string | null };

// وصل تسليم جديد. من أمر العمل: المنتج والكمية الباقية تنملي وحدها. من الفاتورة: بنودها
export default async function NewDeliveryPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const orderId = sp.order && /^[0-9a-f-]{36}$/.test(sp.order) ? sp.order : null;
  const invoiceId = sp.invoice && /^[0-9a-f-]{36}$/.test(sp.invoice) ? sp.invoice : null;
  const [{ data: order }, { data: prev }, { data: customers }, { data: orders }] = await Promise.all([
    orderId ? db.from("work_orders").select("id, no, product, qty, unit, client, client_phone, customer_id, status").eq("id", orderId).maybeSingle() : Promise.resolve({ data: null }),
    orderId ? db.from("delivery_lines").select("qty, note:delivery_notes!inner(order_id)").eq("note.order_id", orderId) : Promise.resolve({ data: [] }),
    db.from("customers").select("id, name").eq("active", true).order("name"),
    db.from("work_orders").select("id, no, product").not("status", "in", "(delivered,cancelled)").order("no", { ascending: false }).limit(200),
  ]);
  let pre: Pre[] = [];
  let invNo: number | null = null;
  let custId: string | null = order?.customer_id ?? null;
  if (invoiceId && can.finance(me.role)) {
    const [{ data: inv }, { data: lines }] = await Promise.all([
      db.from("invoices").select("no, customer_id").eq("id", invoiceId).maybeSingle(),
      db.from("invoice_lines").select("description, qty, unit").eq("invoice_id", invoiceId).order("position"),
    ]);
    invNo = inv?.no ?? null;
    custId = custId ?? inv?.customer_id ?? null;
    pre = (lines ?? []).map((l) => ({ description: l.description, qty: Number(l.qty), unit: l.unit }));
  }
  const delivered = (prev ?? []).reduce((s, l) => s + Number(l.qty), 0);
  const remaining = order?.qty ? Math.max(Number(order.qty) - delivered, 0) : null;
  if (!pre.length && order) pre = [{ description: order.product, qty: remaining || null, unit: order.unit }];

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>وصل تسليم جديد{order ? ` · أمر #${order.no}` : ""}{invNo ? ` · فاتورة #${invNo}` : ""}</h2>
        {order && <Link className="btn ghost sm" href={`/orders/${order.id}`}>رجوع للأمر</Link>}
      </div>
      {order?.qty && (
        <p className="meta" style={{ marginTop: -6 }}>
          كمية الأمر {num(order.qty)} {order.unit ?? ""}، انسلم منها {num(delivered)}، والباقي {num(remaining)}.
        </p>
      )}
      <form action={saveDelivery} className="panel">
        {invoiceId && <input type="hidden" name="invoice_id" value={invoiceId} />}
        <div className="fields">
          {order ? <input type="hidden" name="order_id" value={order.id} /> : (
            <Select name="order_id" label="أمر العمل (اختياري)" options={Object.fromEntries((orders ?? []).map((o) => [o.id, `#${o.no} ${o.product}`]))} />
          )}
          <Select name="customer_id" label="الزبون" options={Object.fromEntries((customers ?? []).map((c) => [c.id, c.name]))} value={custId} />
          <Input name="day" label="التاريخ" type="date" value={today()} />
          <Input name="receiver" label="اسم المستلم" value={order?.client ?? null} />
          <Input name="receiver_phone" label="هاتف المستلم" type="tel" value={order?.client_phone ?? null} />
          <Input name="site" label="مكان التسليم" />
          <Input name="vehicle" label="رقم السيارة" />
          <Input name="driver" label="السائق" />
          <Input name="notes" label="ملاحظات" full />
        </div>
        <div className="tbl" style={{ marginTop: 12 }}>
          <table data-plain>
            <thead><tr><th>الوصف</th><th className="n">الكمية</th><th>الوحدة</th><th className="n">الوزن (كغم)</th></tr></thead>
            <tbody>
              {Array.from({ length: Math.max(ROWS, pre.length + 2) }, (_, i) => (
                <tr key={i}>
                  <td><input name={`desc_${i}`} defaultValue={pre[i]?.description ?? ""} aria-label={`الوصف ${i + 1}`} /></td>
                  <td><input name={`qty_${i}`} type="number" step="any" inputMode="decimal" defaultValue={pre[i]?.qty ?? ""} aria-label={`الكمية ${i + 1}`} style={{ width: 100 }} /></td>
                  <td>
                    <select name={`unit_${i}`} defaultValue={pre[i]?.unit ?? "قطعة"} aria-label={`الوحدة ${i + 1}`}>
                      {[...new Set([...(pre[i]?.unit ? [pre[i].unit!] : []), ...LINE_UNITS])].map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </td>
                  <td><input name={`kg_${i}`} type="number" step="any" inputMode="decimal" aria-label={`الوزن ${i + 1}`} style={{ width: 110 }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {order && !["delivered", "cancelled"].includes(order.status) && (
          <label className="row" style={{ gap: 6, marginTop: 10 }}>
            <input type="checkbox" name="mark_delivered" defaultChecked={remaining !== null && remaining > 0 && pre[0]?.qty === remaining} /> هذا آخر تسليم: علّم الأمر «تم التسليم»
          </label>
        )}
        <div className="actions"><button className="btn" type="submit">حفظ وطباعة</button></div>
      </form>
    </>
  );
}
