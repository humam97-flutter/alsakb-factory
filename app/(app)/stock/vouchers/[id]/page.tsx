import Link from "next/link";
import { notFound } from "next/navigation";
import { Letterhead, Signatures } from "@/components/letterhead";
import { PrintButton } from "@/components/print-button";
import { Alert, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { getBrand } from "@/lib/brand";
import { money, num, VOUCHER_KIND } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteVoucher } from "../../actions";

// السند مطبوع: يوقع عليه أمين المخزن والمستلم
export default async function VoucherPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const [{ data: v }, { data: moves }, brand] = await Promise.all([
    db.from("stock_vouchers").select("*, order:work_orders(id, no, product), supplier:suppliers(name), store:stores(name)").eq("id", id).maybeSingle(),
    db.from("stock_moves").select("id, kind, qty, unit_price, material:materials(code, name, spec, unit, currency)").eq("voucher_id", id).order("created_at"),
    getBrand(),
  ]);
  if (!v) notFound();
  const o = v.order as { id: string; no: number; product: string } | null;
  const s = v.supplier as { name: string } | null;
  const count = v.kind === "count";
  const rows = (moves ?? []).map((m) => ({ ...m, mat: m.material as unknown as { code: string | null; name: string; spec: string | null; unit: string; currency: string } }));
  const total = rows.reduce((a, m) => a + Math.abs(Number(m.qty)) * Number(m.unit_price), 0);
  const cur = rows[0]?.mat.currency ?? "IQD";
  const who = v.kind === "receive" ? "المسلّم" : v.kind === "return" ? "المُرجِع" : "المستلم";
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="paper">
        <div className="noprint actions" style={{ marginTop: 0, marginBottom: 16, paddingTop: 0, borderTop: 0 }}>
          <PrintButton />
          <Link className="btn ghost" href="/stock/vouchers">كل السندات</Link>
        </div>
        <Letterhead
          brand={brand}
          title={VOUCHER_KIND[v.kind]?.label ?? "سند"}
          info={[["الرقم", v.no], ["التاريخ", v.day], ...((v.store as { name: string } | null) ? [["المخزن", (v.store as { name: string }).name] as [string, string]] : []), ...(o ? [["أمر العمل", `#${o.no} ${o.product}`] as [string, string]] : []), ...(s ? [["المورد", s.name] as [string, string]] : [])]}
        />
        {v.person && <p style={{ marginTop: 0 }}>{who}: <b>{v.person}</b></p>}
        <table>
          <thead><tr><th>#</th><th>الرمز</th><th>المادة</th><th className="n">{count ? "الفرق" : "الكمية"}</th><th>الوحدة</th><th className="n">سعر الوحدة</th><th className="n">القيمة</th></tr></thead>
          <tbody>
            {rows.map((m, i) => (
              <tr key={m.id}>
                <td>{i + 1}</td>
                <td className="num">{m.mat.code}</td>
                <td style={{ whiteSpace: "normal" }}>{[m.mat.name, m.mat.spec].filter(Boolean).join(" · ")}</td>
                <td className="n num">{count && Number(m.qty) > 0 ? "+" : ""}{num(Math.abs(Number(m.qty)) * (count ? Math.sign(Number(m.qty)) : 1))}</td>
                <td>{m.mat.unit}</td>
                <td className="n num">{money(m.unit_price, m.mat.currency)}</td>
                <td className="n num">{money(Math.abs(Number(m.qty)) * Number(m.unit_price), m.mat.currency)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7}>{count ? "الجرد طابق الرصيد، ماكو فروقات." : "ماكو بنود."}</td></tr>}
          </tbody>
          {!count && rows.length > 0 && <tfoot><tr><td colSpan={6}><b>المجموع</b></td><td className="n num"><b>{money(total, cur)}</b></td></tr></tfoot>}
        </table>
        {v.note && <p>ملاحظة: {v.note}</p>}
        <Signatures names={["أمين المخزن", who, "المدير"]} manager={brand.manager_name} />
      </div>
      {can.stock(me.role) && (
        <form action={deleteVoucher} className="panel row noprint" style={{ marginTop: 16, maxWidth: 900, marginInline: "auto" }}>
          <input type="hidden" name="id" value={v.id} />
          <label className="row" style={{ fontSize: 13 }}><input type="checkbox" name="confirm" value="yes" style={{ width: "auto" }} /> أؤكد حذف السند (الكميات ترجع مثل ما كانت)</label>
          <button className="btn danger" type="submit">حذف</button>
        </form>
      )}
    </>
  );
}
