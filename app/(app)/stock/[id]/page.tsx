import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { money, MOVE, num } from "@/lib/labels";
import { can, requireRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase/server";
import { getStores } from "@/lib/stores";
import { deleteMaterial } from "../actions";
import { MaterialForm } from "../material-form";

export default async function EditMaterialPage({ params, searchParams }: IdPageProps) {
  await requireRole(can.stock);
  const { id } = await params;
  const { error } = await searchParams;
  const db = await supabase();
  const { data: m } = await db.from("materials").select("*").eq("id", id).maybeSingle();
  if (!m) notFound();
  // كارت الصنف: كل حركة ويا الرصيد بعدها
  const { data: moves } = await db
    .from("stock_moves")
    .select("id, day, kind, qty, unit_price, note, created_at, order:work_orders(id, no), voucher_id")
    .eq("material_id", id)
    .order("day")
    .order("created_at");
  let run = 0;
  const card = (moves ?? []).map((mv) => {
    const d = mv.kind === "issue" ? -Number(mv.qty) : Number(mv.qty);
    run += d;
    return { ...mv, d, run };
  });
  return (
    <>
      <div className="bar">
        <h2>{m.name}</h2>
        {m.code && <span className="meta num">{m.code}</span>}
        <Link className="btn ghost sm" href={`/stock/vouchers/new?kind=issue`}>سند صرف</Link>
        <Link className="btn ghost sm" href={`/stock/vouchers/new?kind=receive`}>سند استلام</Link>
      </div>
      <Alert error={error} />
      <MaterialForm m={m} stores={await getStores()} />
      <h3 className="sec">كارت الصنف</h3>
      {!card.length ? (
        <div className="empty">ماكو حركات على هذي المادة.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th>الحركة</th><th>البيان</th><th className="n">داخل</th><th className="n">طالع</th><th className="n">الرصيد</th><th className="n">السعر</th></tr></thead>
            <tbody>
              {card.map((mv) => {
                const o = mv.order as unknown as { id: string; no: number } | null;
                return (
                  <tr key={mv.id}>
                    <td className="num">{mv.day}</td>
                    <td>{mv.kind === "issue" && mv.d > 0 ? <span className="pill tone-info">إرجاع</span> : <Pill map={MOVE} value={mv.kind} />}</td>
                    <td>
                      {mv.voucher_id && <Link href={`/stock/vouchers/${mv.voucher_id}`}>سند</Link>}
                      {o && <> · <Link href={`/orders/${o.id}`}>أمر #{o.no}</Link></>}
                      {mv.note && <> · {mv.note}</>}
                    </td>
                    <td className="n num pos">{mv.d > 0 ? num(mv.d) : ""}</td>
                    <td className="n num neg">{mv.d < 0 ? num(-mv.d) : ""}</td>
                    <td className="n num"><b>{num(mv.run)}</b></td>
                    <td className="n num">{money(mv.unit_price, m.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {Math.abs(run - Number(m.qty)) > 0.001 && <p className="meta">الرصيد المسجل {num(m.qty)} يختلف عن مجموع الحركات {num(run)} (حركات قديمة قبل تسجيل النظام).</p>}
      <form action={deleteMaterial} className="panel row" style={{ marginTop: 16 }}>
        <input type="hidden" name="id" value={m.id} />
        <label className="row" style={{ fontSize: 13 }}>
          <input type="checkbox" name="confirm" value="yes" style={{ width: "auto" }} /> أؤكد حذف المادة
        </label>
        <button className="btn danger" type="submit">حذف</button>
      </form>
    </>
  );
}
