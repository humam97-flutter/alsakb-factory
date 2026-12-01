import Link from "next/link";
import { notFound } from "next/navigation";
import { Letterhead, Signatures } from "@/components/letterhead";
import { PrintButton } from "@/components/print-button";
import { Alert, type IdPageProps } from "@/components/ui";
import { getBrand } from "@/lib/brand";
import { num } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteDelivery } from "../actions";

// وصل التسليم للطباعة: بدون أسعار، ويا توقيع المستلم
export default async function DeliveryPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: d }, { data: lines }] = await Promise.all([
    db.from("delivery_notes").select("*, customer:customers(name, phone, address), order:work_orders(id, no, product, po_no, drawing_ref), project:projects(name, contract_no)").eq("id", id).maybeSingle(),
    db.from("delivery_lines").select("*").eq("note_id", id).order("position"),
  ]);
  if (!d) notFound();
  const brand = await getBrand();
  const c = d.customer as { name: string; phone: string | null; address: string | null } | null;
  const o = d.order as { id: string; no: number; product: string; po_no: string | null; drawing_ref: string | null } | null;
  const p = d.project as { name: string; contract_no: string | null } | null;
  const ls = lines ?? [];
  const kg = ls.reduce((s, l) => s + Number(l.weight_kg ?? 0), 0);
  const info: [string, React.ReactNode][] = [
    ["التاريخ", d.day],
    ["أمر العمل", o ? `#${o.no}` : null],
    ["طلبكم المرقم", o?.po_no ?? null],
    ["المشروع", p ? `${p.name}${p.contract_no ? ` (عقد ${p.contract_no})` : ""}` : null],
  ];
  const rows: [string, string | null][] = [
    ["الزبون", c?.name ?? null],
    ["المستلم", d.receiver],
    ["هاتف المستلم", d.receiver_phone],
    ["مكان التسليم", d.site ?? c?.address ?? null],
    ["رقم السيارة", d.vehicle],
    ["السائق", d.driver],
  ];

  return (
    <div className="paper">
      <Alert error={sp.error} ok={sp.ok} />
      <div className="noprint actions" style={{ marginTop: 0, marginBottom: 16, paddingTop: 0, borderTop: 0 }}>
        <PrintButton />
        {o && <Link className="btn ghost" href={`/orders/${o.id}`}>أمر العمل</Link>}
        <Link className="btn ghost" href="/deliveries">كل الوصولات</Link>
        <form action={deleteDelivery}>
          <input type="hidden" name="id" value={d.id} />
          <button className="btn ghost" type="submit" data-confirm="تحذف وصل التسليم؟">حذف</button>
        </form>
      </div>
      <Letterhead brand={brand} title={`وصل تسليم #${d.no}`} info={info} />
      <table style={{ width: "auto", minWidth: "60%" }}>
        <tbody>
          {rows.filter(([, v]) => v).map(([l, v]) => (
            <tr key={l}><th style={{ width: "28%", fontSize: 13.5 }}>{l}</th><td style={{ whiteSpace: "normal" }}>{v}</td></tr>
          ))}
        </tbody>
      </table>
      <h3 style={{ marginBottom: 6 }}>المواد المسلّمة</h3>
      <table>
        <thead><tr><th>#</th><th>الوصف</th><th>الكمية</th><th>الوحدة</th>{kg > 0 && <th>الوزن (كغم)</th>}</tr></thead>
        <tbody>
          {ls.map((l, i) => (
            <tr key={l.id}>
              <td>{i + 1}</td>
              <td style={{ whiteSpace: "normal" }}>{l.description}</td>
              <td className="num">{num(l.qty)}</td>
              <td>{l.unit ?? ""}</td>
              {kg > 0 && <td className="num">{l.weight_kg ? num(l.weight_kg) : ""}</td>}
            </tr>
          ))}
        </tbody>
        {kg > 0 && <tfoot><tr><td colSpan={4}><b>الوزن الكلي</b></td><td className="num"><b>{num(kg)}</b></td></tr></tfoot>}
      </table>
      {d.notes && <p style={{ whiteSpace: "pre-wrap" }}>ملاحظات: {d.notes}</p>}
      <p style={{ marginTop: 18 }}>استلمت المواد أعلاه بحالة جيدة ومطابقة للمواصفات والعدد.</p>
      <Signatures names={["المستلم (الاسم والتوقيع)", "المسلّم", "المدير"]} manager={brand.manager_name} />
    </div>
  );
}
