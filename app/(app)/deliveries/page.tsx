import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { num } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

// وصولات التسليم: كل شي طلع من المعمل للزبون، ويا توقيع المستلم
export default async function DeliveriesPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const { data, error } = await db
    .from("delivery_notes")
    .select("id, no, day, receiver, vehicle, site, customer:customers(name), order:work_orders(id, no, product), lines:delivery_lines(qty, unit, weight_kg)")
    .order("no", { ascending: false })
    .limit(300);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0026 بالأول. ({error.message})</div>;

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>وصولات التسليم</h2>
        <Link className="btn" href="/deliveries/new">+ وصل تسليم</Link>
      </div>
      <p className="meta" style={{ marginTop: -6 }}>اطلع الوصل من صفحة أمر العمل حتى تنملي البيانات وحدها. يتطبع بنسختين، والزبون يوقع على الاستلام.</p>
      {!data?.length ? (
        <div className="empty">ماكو وصولات بعد.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>الرقم</th><th>التاريخ</th><th>الزبون</th><th>أمر العمل</th><th>المستلم</th><th>السيارة</th><th className="n">البنود</th><th className="n">الوزن</th></tr></thead>
            <tbody>
              {data.map((d) => {
                const o = d.order as unknown as { id: string; no: number; product: string } | null;
                const ls = (d.lines ?? []) as { qty: number; unit: string | null; weight_kg: number | null }[];
                const kg = ls.reduce((s, l) => s + Number(l.weight_kg ?? 0), 0);
                return (
                  <tr key={d.id}>
                    <td><Link href={`/deliveries/${d.id}`}>#{d.no}</Link></td>
                    <td className="num">{d.day}</td>
                    <td>{(d.customer as unknown as { name: string } | null)?.name ?? ""}</td>
                    <td>{o ? <Link href={`/orders/${o.id}`}>#{o.no} {o.product}</Link> : "—"}</td>
                    <td>{d.receiver ?? ""}</td>
                    <td>{d.vehicle ?? ""}</td>
                    <td className="n num">{ls.length}</td>
                    <td className="n num">{kg ? `${num(kg)} كغم` : "—"}</td>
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
