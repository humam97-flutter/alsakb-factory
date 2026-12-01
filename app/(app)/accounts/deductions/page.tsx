import Link from "next/link";
import { AccountSelect } from "@/components/account-select";
import { Alert, Input, Select, type PageProps } from "@/components/ui";
import { DEDUCTION_KIND } from "@/lib/gl";
import { CURRENCIES, money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteDeduction, releaseRetention, saveDeduction, undoRelease } from "../gl-actions";


// استقطاعات الزباين: الضريبة اللي تستقطعها الدوائر (تنخصم من ضريبة المعمل)، والتأمينات اللي ترجع بعد فترة الضمان
export default async function DeductionsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : today().slice(0, 4);
  const db = await supabase();
  const [{ data, error }, { data: customers }, { data: settings }] = await Promise.all([
    db.from("payment_deductions").select("*, customer:customers(name), invoice:invoices(no)").order("day", { ascending: false }).limit(500),
    db.from("customers").select("id, name").eq("active", true).order("name"),
    db.from("settings").select("tax_withhold_pct, retention_pct").eq("id", 1).maybeSingle(),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0026 بالأول. ({error.message})</div>;
  const rows = data ?? [];
  const held = rows.filter((r) => r.kind === "retention" && !r.released_on);
  const sum = (list: typeof rows, cur: string) => list.filter((r) => r.currency === cur).reduce((s, r) => s + Number(r.amount), 0);
  const taxYear = rows.filter((r) => r.kind === "tax" && r.day.startsWith(year));
  const thisYear = Number(today().slice(0, 4));
  const both = (list: typeof rows) => money(sum(list, "IQD")) + (sum(list, "USD") ? ` + ${money(sum(list, "USD"), "USD")}` : "");

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <form className="bar" method="get">
        <h2>الاستقطاعات والتأمينات</h2>
        <select name="year" defaultValue={year} aria-label="السنة" style={{ maxWidth: 120 }}>
          {[0, 1, 2, 3].map((k) => <option key={k} value={thisYear - k}>{thisYear - k}</option>)}
        </select>
        <button className="btn ghost sm" type="submit">عرض</button>
      </form>
      <p className="meta" style={{ marginTop: -6 }}>
        لما دائرة تدفع وتستقطع ضريبة أو تأمينات، سجّل القبض بالمبلغ الواصل واكتب الاستقطاعات بنفس نموذج القبض. الفاتورة تنسد بالكامل، والضريبة تنحفظ هنا حتى تنخصم من ضريبة دخل المعمل، والتأمينات تبقى دين على الزبون لحد ما تنطلق.
        النسب الافتراضية بالإعدادات: ضريبة {Number(settings?.tax_withhold_pct ?? 3)}% وتأمينات {Number(settings?.retention_pct ?? 5)}%.
      </p>
      <div className="kpis">
        <div className="kpi"><b>{both(taxYear)}</b><span>ضريبة مستقطعة بسنة {year}</span></div>
        <div className="kpi"><b>{both(held)}</b><span>تأمينات محجوزة ما انطلقت</span></div>
        <div className="kpi"><b>{held.length}</b><span>دفعة عليها تأمينات</span></div>
      </div>

      {held.length > 0 && (
        <>
          <h3 className="sec">التأمينات المحجوزة</h3>
          <form action={releaseRetention}>
            <div className="tbl">
              <table>
                <thead><tr><th></th><th>التاريخ</th><th>الزبون</th><th>الفاتورة</th><th>ملاحظة</th><th className="n">المبلغ</th></tr></thead>
                <tbody>
                  {held.map((r) => (
                    <tr key={r.id}>
                      <td><input type="checkbox" name="id" value={r.id} aria-label="اختيار" /></td>
                      <td className="num">{r.day}</td>
                      <td><Link href={`/sales/customers/${r.customer_id}`}>{(r.customer as { name: string } | null)?.name}</Link></td>
                      <td>{r.invoice_id ? <Link href={`/sales/invoices/${r.invoice_id}`}>#{(r.invoice as { no: number } | null)?.no}</Link> : "—"}</td>
                      <td style={{ whiteSpace: "normal" }}>{r.note}</td>
                      <td className="n num">{money(r.amount, r.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="panel" style={{ marginTop: 10 }}>
              <div className="fields">
                <Input name="day" label="تاريخ الإطلاق" type="date" value={today()} />
                <AccountSelect label="دخلت للصندوق / الحساب" />
              </div>
              <div className="actions"><button className="btn" type="submit">سجّل إطلاق المختارة</button></div>
            </div>
          </form>
        </>
      )}

      <h3 className="sec">كل الاستقطاعات</h3>
      {!rows.length ? (
        <div className="empty">ماكو استقطاعات مسجلة.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>الزبون</th><th>الفاتورة</th><th>الحالة</th><th className="n">المبلغ</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="num">{r.day}</td>
                  <td>{DEDUCTION_KIND[r.kind]}{r.pct ? <span className="meta"> {Number(r.pct)}%</span> : null}</td>
                  <td>{(r.customer as { name: string } | null)?.name}</td>
                  <td>{r.invoice_id ? <Link href={`/sales/invoices/${r.invoice_id}`}>#{(r.invoice as { no: number } | null)?.no}</Link> : "—"}</td>
                  <td>
                    {r.kind !== "retention" ? "" : r.released_on ? (
                      <form action={undoRelease} className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="id" value={r.id} />
                        <span className="pill tone-ok">انطلقت {r.released_on}</span>
                        <button className="btn ghost sm" type="submit" data-confirm="تلغي تسجيل الإطلاق؟ المبلغ يطلع من الصندوق.">إلغاء</button>
                      </form>
                    ) : <span className="pill tone-warn">محجوزة</span>}
                  </td>
                  <td className="n num">{money(r.amount, r.currency)}</td>
                  <td>
                    <form action={deleteDeduction}>
                      <input type="hidden" name="id" value={r.id} />
                      <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="sec">استقطاع بدون قبض</h3>
      <p className="meta" style={{ marginTop: -6 }}>إذا الاستقطاع مسجل بالبرنامج كقبض كامل قبل، أو تريد تسجله وحده.</p>
      <form action={saveDeduction} className="panel">
        <div className="fields">
          <Select name="customer_id" label="الزبون" options={Object.fromEntries((customers ?? []).map((c) => [c.id, c.name]))} />
          <Select name="kind" label="النوع" options={DEDUCTION_KIND} value="tax" blank={false} />
          <Input name="amount" label="المبلغ" type="number" required />
          <Select name="currency" label="العملة" options={CURRENCIES} value="IQD" blank={false} />
          <Input name="day" label="التاريخ" type="date" value={today()} />
          <Input name="note" label="ملاحظة" full />
        </div>
        <div className="actions"><button className="btn" type="submit">تسجيل</button></div>
      </form>
    </>
  );
}
