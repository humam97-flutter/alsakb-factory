import Link from "next/link";
import { Alert, Input, type PageProps } from "@/components/ui";
import { type GlAccount, type TbRow } from "@/lib/gl";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteRate, saveRate } from "../gl-actions";

// سعر الدولار اليومي وفرق الصرف: شكد ربحنا أو خسرنا من تغيّر السعر على الفلوس والديون اللي بالدولار
export default async function FxPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today();
  const db = await supabase();
  const [{ data: rates, error }, { data: tb }, { data: accounts }, { data: r }] = await Promise.all([
    db.from("usd_rates").select("*").order("day", { ascending: false }).limit(60),
    db.rpc("gl_trial_balance", { p_from: null, p_to: to }),
    db.from("gl_accounts").select("*"),
    db.rpc("usd_rate_on", { p_day: to }),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0026 بالأول. ({error.message})</div>;
  const rate = Number(r ?? 1500);
  const acc = new Map(((accounts ?? []) as GlAccount[]).map((a) => [a.code, a]));
  const rows = ((tb ?? []) as TbRow[])
    .filter((t) => t.currency === "USD" && acc.get(t.account)?.monetary)
    .map((t) => {
      const usd = Number(t.open_amt) + Number(t.debit) - Number(t.credit);
      const book = Number(t.open_iqd) + Number(t.debit_iqd) - Number(t.credit_iqd);
      return { code: t.account, name: acc.get(t.account)?.name ?? t.account, usd, book, now: usd * rate, diff: Math.round(usd * rate - book) };
    })
    .filter((x) => Math.abs(x.usd) > 0.004 || Math.abs(x.diff) > 0.5);
  const total = rows.reduce((s, x) => s + x.diff, 0);
  const list = rates ?? [];

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <form className="bar" method="get">
        <h2>سعر الدولار وفرق الصرف</h2>
        <label className="row" style={{ gap: 6 }}>لحد <input type="date" name="to" defaultValue={to} style={{ maxWidth: 160 }} /></label>
        <button className="btn ghost sm" type="submit">عرض</button>
      </form>
      <div className="kpis">
        <div className="kpi"><b>{money(rate)}</b><span>سعر الدولار يوم {to}</span></div>
        <div className="kpi"><b className={total < 0 ? "tone-bad" : "tone-ok"}>{money(total)}</b><span>{total < 0 ? "خسارة فرق صرف لحد الآن" : "ربح فرق صرف لحد الآن"}</span></div>
      </div>

      {rows.length > 0 && (
        <div className="tbl">
          <table>
            <thead><tr><th>الحساب</th><th className="n">الرصيد بالدولار</th><th className="n">المسجل بالدينار</th><th className="n">قيمته اليوم</th><th className="n">الفرق</th></tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.code}>
                  <td><Link href={`/accounts/ledger/${x.code}?to=${to}`}>{x.code} · {x.name}</Link></td>
                  <td className="n num">{money(x.usd, "USD")}</td>
                  <td className="n num">{money(x.book)}</td>
                  <td className="n num">{money(x.now)}</td>
                  <td className={`n num ${x.diff < 0 ? "neg" : "pos"}`}>{money(x.diff)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="meta">
        كل حركة بالدولار تنسجل بالدينار بسعر يومها. لما يتغير السعر، الدولار اللي بالصندوق وديون الزباين والموردين بالدولار تصير قيمتها غير، والفرق يطلع هنا ويدخل بالأرباح (حساب 38).
        الدين اللي انسدد بسعر غير سعر الفاتورة يطلع فرقه هنا هم. التصريف بالصندوق ياخذ السعر الفعلي اللي صرفت بيه.
      </p>

      <h3 className="sec">تسجيل سعر</h3>
      <form action={saveRate} className="panel">
        <div className="fields">
          <Input name="day" label="من يوم" type="date" value={today()} />
          <Input name="rate" label="دينار لكل دولار" type="number" required />
          <Input name="note" label="ملاحظة (مثلاً: سعر البورصة)" />
        </div>
        <div className="actions"><button className="btn" type="submit">حفظ</button></div>
      </form>
      <p className="meta">السعر يبقى ساري لحد ما تسجل سعر جديد. تغيير السعر من الإعدادات ينسجل هنا وحده بتاريخ اليوم. تغيير سعر قديم يغير قيود الدولار من ذاك اليوم.</p>

      {list.length > 0 && (
        <div className="tbl">
          <table>
            <thead><tr><th>من يوم</th><th className="n">السعر</th><th>ملاحظة</th><th></th></tr></thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.day}>
                  <td className="num">{x.day}</td>
                  <td className="n num">{money(x.rate)}</td>
                  <td>{x.note}</td>
                  <td>
                    {list.length > 1 && (
                      <form action={deleteRate}>
                        <input type="hidden" name="day" value={x.day} />
                        <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
