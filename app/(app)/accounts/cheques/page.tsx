import Link from "next/link";
import { AccountSelect } from "@/components/account-select";
import { Alert, Input, Pill, Select, type PageProps } from "@/components/ui";
import { CHEQUE_DIR, CHEQUE_STATUS, CURRENCIES, money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteCheque, saveCheque, setChequeStatus } from "../actions";

const daysTo = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);

// سجل الصكوك: الوارد من الزبائن والصادر للموردين، وتواريخ استحقاقها
export default async function ChequesPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const dir = sp.dir === "out" ? "out" : sp.dir === "in" ? "in" : "";
  const all = sp.all === "1";
  const db = await supabase();
  let q = db.from("cheques").select("*, customer:customers(id, name), supplier:suppliers(id, name)").order("due_date");
  if (dir) q = q.eq("direction", dir);
  if (!all) q = q.in("status", ["pending", "deposited", "bounced"]);
  const [{ data: rows, error }, { data: customers }, { data: suppliers }] = await Promise.all([
    q,
    db.from("customers").select("id, name").eq("active", true).order("name"),
    db.from("suppliers").select("id, name").eq("active", true).order("name"),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0020 بالأول. ({error.message})</div>;
  const open = (rows ?? []).filter((r) => r.status === "pending" || r.status === "deposited");
  const sum = (d: string, cur: string) => open.filter((r) => r.direction === d && r.currency === cur).reduce((s, r) => s + Number(r.amount), 0);
  const link = (o: Record<string, string>) => "?" + new URLSearchParams({ ...(dir ? { dir } : {}), ...(all ? { all: "1" } : {}), ...o }).toString();

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>الصكوك</h2>
        <Link className={`btn sm ${!dir ? "" : "ghost"}`} href={link({ dir: "" })}>الكل</Link>
        <Link className={`btn sm ${dir === "in" ? "" : "ghost"}`} href={link({ dir: "in" })}>الواردة</Link>
        <Link className={`btn sm ${dir === "out" ? "" : "ghost"}`} href={link({ dir: "out" })}>الصادرة</Link>
        <Link className="btn ghost sm" href={link({ all: all ? "" : "1" })}>{all ? "المفتوحة بس" : "حتى المنصرفة والملغية"}</Link>
      </div>
      <div className="kpis">
        <div className="kpi"><b>{money(sum("in", "IQD"))}</b><span>واردة بالطريق (دينار)</span></div>
        <div className="kpi"><b>{money(sum("in", "USD"), "USD")}</b><span>واردة بالطريق (دولار)</span></div>
        <div className="kpi"><b>{money(sum("out", "IQD"))}</b><span>صادرة ما انصرفت (دينار)</span></div>
        <div className="kpi"><b>{money(sum("out", "USD"), "USD")}</b><span>صادرة ما انصرفت (دولار)</span></div>
      </div>

      {!rows?.length ? (
        <div className="empty">ماكو صكوك مفتوحة.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>الاستحقاق</th><th>النوع</th><th>الجهة</th><th>رقم الصك</th><th>المصرف</th><th className="n">المبلغ</th><th>الحالة</th><th>تغيير الحالة</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const d = daysTo(r.due_date);
                const party = (r.customer ?? r.supplier) as { id: string; name: string } | null;
                const openNow = r.status === "pending" || r.status === "deposited";
                return (
                  <tr key={r.id}>
                    <td className="num">
                      {r.due_date}
                      {openNow && <div className={`meta ${d < 0 ? "neg" : ""}`}>{d < 0 ? `فات ${-d} يوم` : d === 0 ? "اليوم" : `باقي ${d} يوم`}</div>}
                    </td>
                    <td>{r.direction === "in" ? "وارد" : "صادر"}</td>
                    <td>{party ? <Link href={r.direction === "in" ? `/sales/customers/${party.id}` : `/purchases/suppliers/${party.id}`}>{party.name}</Link> : r.party}</td>
                    <td className="num">{r.no}</td>
                    <td>{r.bank}</td>
                    <td className="n num">{money(r.amount, r.currency)}</td>
                    <td><Pill map={CHEQUE_STATUS} value={r.status} /></td>
                    <td>
                      <form action={setChequeStatus} className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="id" value={r.id} />
                        <select name="status" defaultValue={r.status} aria-label="الحالة" style={{ minWidth: 120 }}>
                          {Object.entries(CHEQUE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                        </select>
                        <button className="btn ghost sm" type="submit">حفظ</button>
                      </form>
                    </td>
                    <td>
                      {r.status !== "cleared" && (
                        <form action={deleteCheque}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="btn ghost sm" type="submit" aria-label="حذف الصك">×</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="meta">الصك الوارد ما ينقص دين الزبون إلا لما تخليه «انصرف»، وقتها ينسجل قبض بالصندوق أو الحساب المختار. إذا رجّعته لحالة ثانية ينحذف القبض. الصادر نفس الشي ويا المورد.</p>

      <h3 className="sec">صك جديد</h3>
      <form action={saveCheque} className="panel">
        <div className="fields">
          <Select name="direction" label="النوع" options={CHEQUE_DIR} value={dir || "in"} blank={false} />
          <Select name="customer_id" label="الزبون (للوارد)" options={Object.fromEntries((customers ?? []).map((c) => [c.id, c.name]))} />
          <Select name="supplier_id" label="المورد (للصادر)" options={Object.fromEntries((suppliers ?? []).map((c) => [c.id, c.name]))} />
          <Input name="no" label="رقم الصك" required />
          <Input name="bank" label="المصرف" />
          <Input name="amount" label="المبلغ" type="number" required />
          <Select name="currency" label="العملة" options={CURRENCIES} value="IQD" blank={false} />
          <Input name="issue_day" label="تاريخ الاستلام أو الإصدار" type="date" value={today()} />
          <Input name="due_date" label="تاريخ الاستحقاق" type="date" required />
          <AccountSelect label="ينصرف بالحساب" />
          <Input name="note" label="ملاحظة" full />
        </div>
        <div className="actions"><button className="btn" type="submit">تسجيل</button></div>
      </form>
    </>
  );
}
