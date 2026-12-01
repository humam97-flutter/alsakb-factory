import { cut, Pager, paging } from "@/components/pager";
import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { num, ORDER_STATUS, PRIORITY, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

export default async function OrdersPage({ searchParams }: PageProps) {
  const __sp = await searchParams;
  const { status, q, error } = __sp;
  const pg = paging(__sp);
  const me = await getMe();
  const db = await supabase();
  let query = db
    .from("work_orders")
    .select("id, no, client, product, qty, unit, status, priority, due_date, machines, owner:workers(full_name), stages:work_order_stages(status)")
    .order("due_date", { ascending: true, nullsFirst: false })
    .range(pg.from, pg.to);
  if (status) query = query.eq("status", status);
  else query = query.not("status", "in", "(delivered,cancelled)");
  if (q) query = query.or(`product.ilike.%${q}%,client.ilike.%${q}%,po_no.ilike.%${q}%,drawing_ref.ilike.%${q}%`);
  const { data: ordersAll } = await query;
  const { rows: orders, more } = cut(ordersAll);
  const t = today();

  return (
    <>
      <Alert error={error} />
      <form className="bar" method="get">
        <h2>أوامر العمل</h2>
        <input name="q" type="search" placeholder="بحث بالمنتج، الزبون، رقم الطلب أو الخريطة" defaultValue={q} aria-label="بحث" />
        <select name="status" defaultValue={status ?? ""} aria-label="الحالة">
          <option value="">المفتوحة</option>
          {Object.entries(ORDER_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <button className="btn ghost" type="submit">
          عرض
        </button>
        {can.production(me.role) && (
          <Link className="btn" href="/orders/new">
            + أمر عمل
          </Link>
        )}
        <a className="btn ghost sm" href="/export/orders">Excel</a>
        {can.finance(me.role) && <a className="btn ghost sm" href="/export/order-costs">Excel الكلفة</a>}
      </form>
      {!orders?.length ? (
        <div className="empty">لا توجد أوامر عمل هنا.{can.production(me.role) && " اضغط «+ أمر عمل» لتسجيل أول أمر."}</div>
      ) : (
        <div className="grid">
          {orders.map((o) => {
            const late = o.due_date && o.due_date < t && !["done", "delivered", "cancelled"].includes(o.status);
            const stages = (o.stages ?? []) as { status: string }[];
            const done = stages.filter((s) => s.status === "done").length;
            const owner = o.owner as unknown as { full_name: string } | null;
            return (
              <Link key={o.id} href={`/orders/${o.id}`} className={`card s-${late ? "bad" : ORDER_STATUS[o.status].tone}`}>
                <div className="row between">
                  <span className="t">
                    #{o.no} · {o.product}
                  </span>
                  <Pill map={ORDER_STATUS} value={o.status} />
                </div>
                <div className="meta">
                  {o.client && <span>الزبون: {o.client}</span>}
                  {o.qty && (
                    <span>
                      <span className="num">{num(o.qty)}</span> {o.unit}
                    </span>
                  )}
                  {o.due_date && (
                    <span>
                      التسليم: <span className="num">{o.due_date}</span> {late && <b className="tone-bad">متأخر</b>}
                    </span>
                  )}
                  {owner && <span>المسؤول: {owner.full_name}</span>}
                  {o.priority !== "normal" && <Pill map={PRIORITY} value={o.priority} />}
                </div>
                {stages.length > 0 && (
                  <div className="meta">
                    المراحل:{" "}
                    <span className="num">
                      {done} / {stages.length}
                    </span>
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
      <Pager page={pg.page} more={more} sp={__sp} path="/orders" />
    </>
  );
}
