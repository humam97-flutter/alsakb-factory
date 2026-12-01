import { AccountSelect } from "@/components/account-select";
import { Input, Select } from "@/components/ui";
import { CURRENCIES, PAY_METHOD, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { savePayment } from "./actions";

export async function PaymentForm({
  back,
  customerId,
  customers,
  invoices,
  invoiceId,
  currency = "IQD",
  amount,
}: {
  back: string;
  customerId?: string;
  customers?: { id: string; name: string }[];
  invoices?: { id: string; label: string }[];
  invoiceId?: string;
  currency?: string;
  amount?: number;
}) {
  const db = await supabase();
  const { data: st } = await db.from("settings").select("tax_withhold_pct, retention_pct").eq("id", 1).maybeSingle();
  return (
    <form action={savePayment} className="panel">
      <input type="hidden" name="back" value={back} />
      {customerId && <input type="hidden" name="customer_id" value={customerId} />}
      {invoiceId && <input type="hidden" name="invoice_id" value={invoiceId} />}
      <div className="fields">
        {!customerId && customers && (
          <Select name="customer_id" label="الزبون" options={Object.fromEntries(customers.map((c) => [c.id, c.name]))} />
        )}
        {!invoiceId && invoices && invoices.length > 0 && (
          <Select name="invoice_id" label="على فاتورة (اختياري)" options={Object.fromEntries(invoices.map((i) => [i.id, i.label]))} />
        )}
        <Input name="amount" label="المبلغ" type="number" value={amount && amount > 0 ? amount : null} required />
        <Select name="currency" label="العملة" options={CURRENCIES} value={currency} blank={false} />
        <Select name="method" label="طريقة الدفع" options={PAY_METHOD} value="cash" blank={false} />
        <AccountSelect />
        <Input name="day" label="التاريخ" type="date" value={today()} />
        <Input name="note" label="ملاحظة (رقم الصك أو الحوالة)" full />
      </div>
      {st && (
        <details style={{ marginTop: 10 }}>
          <summary className="meta">استقطاعات الدائرة (ضريبة، تأمينات)</summary>
          <p className="meta">المبلغ فوق هو الواصل فعلاً. الاستقطاعات تنطرح من دين الزبون ويا القبض. اكتب المبلغ أو النسبة من مبلغ الدفعة الكلي (الواصل + الاستقطاعات).</p>
          <div className="fields">
            <Input name="ded_tax" label={`ضريبة مستقطعة (مبلغ أو نسبة%، عادة ${Number(st.tax_withhold_pct)}%)`} />
            <Input name="ded_retention" label={`تأمينات محجوزة (مبلغ أو نسبة%، عادة ${Number(st.retention_pct)}%)`} />
            <Input name="ded_other" label="استقطاع آخر (رسوم، طوابع)" />
          </div>
        </details>
      )}
      <div className="actions"><button className="btn" type="submit">تسجيل القبض</button></div>
    </form>
  );
}
