import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { ASSET_CATEGORY, ASSET_STATUS, money } from "@/lib/labels";
import { getStores } from "@/lib/stores";
import { supabase } from "@/lib/supabase/server";
import { AssetForm } from "./asset-form";

export default async function AssetsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const showAll = sp.all === "1";
  let q = db.from("asset_values").select("*").order("category").order("name");
  if (sp.cat && ASSET_CATEGORY[sp.cat]) q = q.eq("category", sp.cat);
  if (!showAll) q = q.in("status", ["active", "repair"]);
  const [{ data: rows, error }, { data: suppliers }, { data: machines }] = await Promise.all([
    q,
    db.from("suppliers").select("id, name").eq("active", true).order("name"),
    db.from("machines").select("id, code, name").order("code"),
  ]);
  const stores = await getStores();
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0021 بالأول. ({error.message})</div>;
  const sum = (k: "cost" | "book_value" | "monthly", c: string) => (rows ?? []).filter((r) => r.currency === c).reduce((s, r) => s + Number(r[k]), 0);
  const link = (o: Record<string, string>) => "?" + new URLSearchParams({ ...(sp.cat ? { cat: sp.cat } : {}), ...(showAll ? { all: "1" } : {}), ...o }).toString();
  const hasUsd = (rows ?? []).some((r) => r.currency === "USD");
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>الأصول</h2>
        <Link className="btn ghost sm" href={link({ all: showAll ? "" : "1" })}>{showAll ? "اللي بالخدمة بس" : "حتى المباعة والمشطوبة"}</Link>
      </div>
      <p className="meta" style={{ marginTop: -6 }}>كل شي ينشترى ويبقى سنين (مكائن، معدات، عدد، سيارات، أثاث، حاسبات). البند بفاتورة الشراء تكدر تحوله أصل من صفحة الفاتورة.</p>
      <div className="kpis">
        <div className="kpi"><b>{money(sum("cost", "IQD"))}</b><span>كلفة الشراء{hasUsd ? ` + ${money(sum("cost", "USD"), "USD")}` : ""}</span></div>
        <div className="kpi"><b>{money(sum("book_value", "IQD"))}</b><span>القيمة الحالية بعد الاندثار{hasUsd ? ` + ${money(sum("book_value", "USD"), "USD")}` : ""}</span></div>
        <div className="kpi"><b>{money(sum("monthly", "IQD"))}</b><span>الاندثار الشهري{hasUsd ? ` + ${money(sum("monthly", "USD"), "USD")}` : ""}</span></div>
        <div className="kpi"><b>{(rows ?? []).length}</b><span>عدد الأصول</span></div>
      </div>
      <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        <Link className={`btn sm ${!sp.cat ? "" : "ghost"}`} href={link({ cat: "" })}>الكل</Link>
        {Object.entries(ASSET_CATEGORY).map(([k, v]) => <Link key={k} className={`btn sm ${sp.cat === k ? "" : "ghost"}`} href={link({ cat: k })}>{v}</Link>)}
      </div>
      {!rows?.length ? (
        <div className="empty">ماكو أصول مسجلة. ضيف أول أصل من تحت.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>الرمز</th><th>الأصل</th><th>الصنف</th><th>الشراء</th><th className="n">الكلفة</th><th className="n">القيمة الحالية</th><th>المسؤول / المكان</th><th>الحالة</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="num"><Link href={`/assets/${a.id}`}>{a.code}</Link></td>
                  <td><Link href={`/assets/${a.id}`}>{a.name}</Link></td>
                  <td>{ASSET_CATEGORY[a.category]}</td>
                  <td className="num">{a.purchase_day}</td>
                  <td className="n num">{money(a.cost, a.currency)}</td>
                  <td className="n num">{money(a.book_value, a.currency)}</td>
                  <td>{[a.custodian, a.location].filter(Boolean).join(" · ")}</td>
                  <td><Pill map={ASSET_STATUS} value={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="sec">أصل جديد</h3>
      <AssetForm a={null} suppliers={suppliers ?? []} machines={machines ?? []} stores={stores} />
    </>
  );
}
