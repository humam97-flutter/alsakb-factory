import Link from "next/link";
import { Alert, Input, type PageProps } from "@/components/ui";
import { today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { saveJournal } from "../../gl-actions";

const ROWS = 8;

// قيد يدوي: للتسويات اللي ما إلها شاشة بالبرنامج (إيجار مستحق، تصحيح رصيد، إقفال سنة...)
export default async function NewJournalPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const { data: accounts } = await db.from("gl_accounts").select("code, name, parent, active").eq("active", true).not("parent", "is", null).order("code");
  const opts = (accounts ?? []).map((a) => (
    <option key={a.code} value={a.code}>{a.code} · {a.name}</option>
  ));

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>قيد يدوي</h2><Link className="btn ghost sm" href="/accounts/chart">دليل الحسابات</Link></div>
      <p className="meta" style={{ marginTop: -6 }}>
        كل سطر إما مدين أو دائن. مجموع المدين لازم يساوي مجموع الدائن بكل عملة، وإلا ما ينحفظ. الحركات العادية (فواتير، قبض، مصاريف، رواتب) لا تسجلها هنا لأنها تنقيد وحدها.
      </p>
      <form action={saveJournal} className="panel">
        <div className="fields">
          <Input name="day" label="التاريخ" type="date" value={today()} />
          <Input name="memo" label="البيان" required full />
        </div>
        <div className="tbl" style={{ marginTop: 12 }}>
          <table data-plain>
            <thead><tr><th>الحساب</th><th>الطرف أو التفصيل</th><th>العملة</th><th className="n">مدين</th><th className="n">دائن</th></tr></thead>
            <tbody>
              {Array.from({ length: ROWS }, (_, i) => (
                <tr key={i}>
                  <td>
                    <select name={`account_${i}`} aria-label={`الحساب ${i + 1}`} defaultValue="">
                      <option value=""></option>
                      {opts}
                    </select>
                  </td>
                  <td><input name={`party_${i}`} aria-label={`الطرف ${i + 1}`} /></td>
                  <td>
                    <select name={`currency_${i}`} aria-label={`العملة ${i + 1}`} defaultValue="IQD">
                      <option value="IQD">دينار</option>
                      <option value="USD">دولار</option>
                    </select>
                  </td>
                  <td><input name={`debit_${i}`} type="number" step="any" inputMode="decimal" aria-label={`مدين ${i + 1}`} /></td>
                  <td><input name={`credit_${i}`} type="number" step="any" inputMode="decimal" aria-label={`دائن ${i + 1}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions"><button className="btn" type="submit">حفظ القيد</button></div>
      </form>
      <p className="meta">
        أمثلة: إيجار مستحق ما انصرف بعد: مدين 34 المصاريف العامة، دائن 269 دائنون آخرون. تصحيح رصيد افتتاحي للمخزن: مدين 131 مخزون المواد، دائن 231 أرصدة افتتاحية.
      </p>
    </>
  );
}
