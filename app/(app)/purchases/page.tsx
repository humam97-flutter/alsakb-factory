import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { money, PURCHASE_KIND, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

// الصفحة الرئيسية للمشتريات: مشتريات الشهر حسب النوع، وشنو ينتظر
export default async function PurchasesPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  if (!can.finance(me.role)) redirect("/purchases/requests");
  const db = await supabase();
  const month = (sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today().slice(0, 7)) + "-01";
  const [{ data: byKind, error }, { data: unpaid }, { data: notIn }, { count: reqs }] = await Promise.all([
    db.from("purchase_kind_monthly").select("*").eq("month", month),
    db.from("purchase_totals").select("invoice_id, currency, balance").gt("balance", 0),
    db.from("purchase_invoices").select("id, no, day, kind, supplier:suppliers(name)").in("kind", ["materials", "consumables"]).is("received_at", null).order("day").limit(20),
    db.from("purchase_requests").select("id", { count: "exact", head: true }).in("status", ["pending", "approved"]),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0022 بالأول. ({error.message})</div>;
  const rows = byKind ?? [];
  const sum = (k: string, c: string) => rows.filter((r) => r.kind === k && r.currency === c).reduce((s, r) => s + Number(r.total), 0);
  const cnt = (k: string) => rows.filter((r) => r.kind === k).reduce((s, r) => s + Number(r.invoices), 0);
  const all = (c: string) => rows.filter((r) => r.currency === c).reduce((s, r) => s + Number(r.total), 0);
  const owe = (c: string) => (unpaid ?? []).filter((r) => r.currency === c).reduce((s, r) => s + Number(r.balance), 0);
  const prev = new Date(month);
  prev.setMonth(prev.getMonth() - 1);
  const next = new Date(month);
  next.setMonth(next.getMonth() + 1);
  const ym = (d: Date) => d.toISOString().slice(0, 7);

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>المشتريات</h2>
        <Link className="btn ghost sm" href={`/purchases?month=${ym(prev)}`}>‹ الشهر السابق</Link>
        <span className="num">{month.slice(0, 7)}</span>
        {ym(next) <= today().slice(0, 7) && <Link className="btn ghost sm" href={`/purchases?month=${ym(next)}`}>الشهر الجاي ›</Link>}
      </div>
      <div className="kpis">
        <div className="kpi"><b>{money(all("IQD"))}</b><span>مشتريات الشهر{all("USD") > 0 ? ` + ${money(all("USD"), "USD")}` : ""}</span></div>
        <div className="kpi"><b className={owe("IQD") > 0 ? "tone-bad" : ""}>{money(owe("IQD"))}</b><span>علينا للموردين (كل الفواتير){owe("USD") > 0 ? ` + ${money(owe("USD"), "USD")}` : ""}</span></div>
        <div className="kpi"><b>{(notIn ?? []).length}</b><span>فواتير مواد ما دخلت المخزن</span></div>
        <div className="kpi"><b>{reqs ?? 0}</b><span>طلبات شراء مفتوحة</span></div>
      </div>

      <h3 className="sec">أنواع المشتريات</h3>
      <div className="kinds-grid">
        {Object.entries(PURCHASE_KIND).map(([k, v]) => (
          <div key={k} className="panel kind-card">
            <div className="row between">
              <span className={`pill tone-${v.tone}`}>{v.label}</span>
              <span className="meta"><span className="num">{cnt(k)}</span> فاتورة</span>
            </div>
            <b className="num">{money(sum(k, "IQD"))}</b>
            {sum(k, "USD") > 0 && <b className="num">{money(sum(k, "USD"), "USD")}</b>}
            <p className="meta">{v.hint}.</p>
            <div className="row" style={{ gap: 6 }}>
              <Link className="btn sm" href={`/purchases/invoices/new?kind=${k}`}>+ فاتورة</Link>
              <Link className="btn ghost sm" href={`/purchases/invoices?kind=${k}`}>الفواتير</Link>
            </div>
          </div>
        ))}
      </div>

      {(notIn ?? []).length > 0 && (
        <>
          <h3 className="sec">مواد اشتريناها وما دخلت المخزن</h3>
          <div className="tbl">
            <table>
              <thead><tr><th>الفاتورة</th><th>النوع</th><th>التاريخ</th><th>المورد</th></tr></thead>
              <tbody>
                {notIn!.map((i) => (
                  <tr key={i.id}>
                    <td className="num"><Link href={`/purchases/invoices/${i.id}`}>#{i.no}</Link></td>
                    <td>{PURCHASE_KIND[i.kind]?.label}</td>
                    <td className="num">{i.day}</td>
                    <td>{(i.supplier as unknown as { name: string } | null)?.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
