import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Input, Pill, Select, type IdPageProps } from "@/components/ui";
import { ASSET_STATUS, money, today } from "@/lib/labels";
import { getStores } from "@/lib/stores";
import { supabase } from "@/lib/supabase/server";
import { deleteAsset, disposeAsset, restoreAsset } from "../actions";
import { AssetForm } from "../asset-form";

export default async function AssetPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: a }, { data: suppliers }, { data: machines }, { data: dep }] = await Promise.all([
    db.from("asset_values").select("*").eq("id", id).maybeSingle(),
    db.from("suppliers").select("id, name").order("name"),
    db.from("machines").select("id, code, name").order("code"),
    db.from("asset_depreciation_monthly").select("month, amount").eq("asset_id", id).order("month"),
  ]);
  if (!a) notFound();
  const stores = await getStores();
  const months = Math.ceil(Number(a.life_years) * 12);
  const gone = a.status === "sold" || a.status === "disposed";
  const gain = gone && a.disposal_value !== null ? Number(a.disposal_value) - Number(a.book_value) : null;
  // آخر 12 شهر من جدول الاندثار
  const recent = (dep ?? []).slice(-12);
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>{a.name}</h2>
        <span className="meta num">{a.code}</span>
        <Pill map={ASSET_STATUS} value={a.status} />
        {a.purchase_invoice_id && <Link className="btn ghost sm" href={`/purchases/invoices/${a.purchase_invoice_id}`}>فاتورة الشراء</Link>}
        {a.machine_id && <Link className="btn ghost sm" href={`/machines/${a.machine_id}`}>الماكنة</Link>}
      </div>
      <div className="kpis">
        <div className="kpi"><b>{money(a.cost, a.currency)}</b><span>الكلفة</span></div>
        <div className="kpi"><b>{money(a.depreciated, a.currency)}</b><span>{`اندثر لحد الآن (${(dep ?? []).length} من ${months} شهر)`}</span></div>
        <div className="kpi"><b>{money(a.book_value, a.currency)}</b><span>القيمة الحالية</span></div>
        <div className="kpi"><b>{money(a.monthly, a.currency)}</b><span>الاندثار الشهري</span></div>
      </div>
      {gone && (
        <p className="meta">
          {a.status === "sold" ? "انباع" : "انشطب"} بتاريخ {a.disposed_on}
          {a.disposal_value !== null && <> بـ {money(a.disposal_value, a.currency)}، {gain! >= 0 ? "ربح" : "خسارة"} {money(Math.abs(gain!), a.currency)} عن القيمة الحالية</>}.
        </p>
      )}
      <AssetForm a={a} suppliers={suppliers ?? []} machines={machines ?? []} stores={stores} />

      {recent.length > 0 && (
        <>
          <h3 className="sec">الاندثار (آخر 12 شهر)</h3>
          <div className="tbl">
            <table>
              <thead><tr><th>الشهر</th><th className="n">المبلغ</th></tr></thead>
              <tbody>{recent.map((d) => <tr key={d.month}><td className="num">{d.month.slice(0, 7)}</td><td className="n num">{money(d.amount, a.currency)}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}

      {!gone ? (
        <>
          <h3 className="sec">بيع أو شطب</h3>
          <form action={disposeAsset} className="panel">
            <input type="hidden" name="id" value={a.id} />
            <div className="fields">
              <Select name="status" label="العملية" options={{ sold: "بيع", disposed: "شطب (تلف أو ضياع)" }} value="sold" blank={false} />
              <Input name="disposed_on" label="التاريخ" type="date" value={today()} />
              <Input name="disposal_value" label="مبلغ البيع" type="number" />
            </div>
            <div className="actions"><button className="btn ghost" type="submit">تسجيل</button></div>
          </form>
        </>
      ) : (
        <form action={restoreAsset} className="actions">
          <input type="hidden" name="id" value={a.id} />
          <button className="btn ghost" type="submit">رجّعه للخدمة</button>
        </form>
      )}

      <form action={deleteAsset} className="panel row" style={{ marginTop: 24 }}>
        <input type="hidden" name="id" value={a.id} />
        <label className="row" style={{ fontSize: 13 }}><input type="checkbox" name="confirm" value="yes" style={{ width: "auto" }} /> أؤكد حذف الأصل (للتسجيل الغلط بس)</label>
        <button className="btn danger" type="submit">حذف</button>
      </form>
    </>
  );
}
