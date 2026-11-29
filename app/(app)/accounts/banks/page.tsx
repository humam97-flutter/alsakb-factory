import { Alert, Input, Select, type PageProps } from "@/components/ui";
import { ACCOUNT_KIND, CURRENCIES, money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { saveAccount, saveTransfer, toggleAccount } from "../actions";

// الصناديق والحسابات المصرفية: الرصيد لكل واحد، والتحويل بينها
export default async function BanksPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const { data: accts, error } = await db.from("account_balances").select("*").order("is_default", { ascending: false }).order("name");
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0020 بالأول. ({error.message})</div>;
  const total = (cur: string) => (accts ?? []).filter((a) => a.currency === cur).reduce((s, a) => s + Number(a.balance), 0);
  const active = (accts ?? []).filter((a) => a.active);
  const opts = Object.fromEntries(active.map((a) => [a.id, `${a.name} (${money(a.balance, a.currency)})`]));
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>الصناديق والمصارف</h2></div>
      <div className="kpis">
        <div className="kpi"><b>{money(total("IQD"))}</b><span>كل الأموال (دينار)</span></div>
        <div className="kpi"><b>{money(total("USD"), "USD")}</b><span>كل الأموال (دولار)</span></div>
      </div>
      <div className="tbl">
        <table>
          <thead><tr><th>الاسم</th><th>النوع</th><th>المصرف / رقم الحساب</th><th className="n">الرصيد</th><th></th></tr></thead>
          <tbody>
            {(accts ?? []).map((a) => (
              <tr key={a.id} style={a.active ? undefined : { opacity: 0.55 }}>
                <td><a href={`/accounts/cash?account=${a.id}`}>{a.name}</a>{a.is_default && <span className="meta"> · الرئيسي</span>}</td>
                <td>{ACCOUNT_KIND[a.kind]}</td>
                <td>{[a.bank, a.account_no].filter(Boolean).join(" · ")}</td>
                <td className={`n num ${Number(a.balance) < 0 ? "neg" : ""}`}>{money(a.balance, a.currency)}</td>
                <td>
                  {!a.is_default && (
                    <form action={toggleAccount}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="active" value={a.active ? "0" : "1"} />
                      <button className="btn ghost sm" type="submit">{a.active ? "إيقاف" : "تفعيل"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta">كل قبض أو تسديد أو مصروف بدون حساب يروح للصندوق الرئيسي لعملته. اضغط على اسم الحساب حتى تشوف حركته.</p>

      <h3 className="sec">تحويل بين حسابين</h3>
      <form action={saveTransfer} className="panel">
        <div className="fields">
          <Select name="from" label="من" options={opts} />
          <Select name="to" label="إلى" options={opts} />
          <Input name="amount" label="المبلغ" type="number" required />
          <Input name="got" label="إذا العملة مختلفة: شكد وصل" type="number" />
          <Input name="day" label="التاريخ" type="date" value={today()} />
          <Input name="note" label="ملاحظة" />
        </div>
        <div className="actions"><button className="btn" type="submit">تحويل</button></div>
      </form>

      <h3 className="sec">صندوق أو حساب جديد</h3>
      <form action={saveAccount} className="panel">
        <div className="fields">
          <Input name="name" label="الاسم" required />
          <Select name="kind" label="النوع" options={ACCOUNT_KIND} value="bank" blank={false} />
          <Select name="currency" label="العملة" options={CURRENCIES} value="IQD" blank={false} />
          <Input name="bank" label="المصرف" />
          <Input name="account_no" label="رقم الحساب" />
          <Input name="opening" label="الرصيد الحالي (افتتاحي)" type="number" />
        </div>
        <div className="actions"><button className="btn" type="submit">إضافة</button></div>
      </form>
    </>
  );
}
