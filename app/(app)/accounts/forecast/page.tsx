import Link from "next/link";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

const WEEKS = 8;
const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

type Item = { day: string; label: string; amount: number; href?: string };

// التدفق النقدي: شكد راح يدخل ويطلع بالأسابيع الجاية، وشكد يبقى بالصندوق
export default async function ForecastPage() {
  const db = await supabase();
  const d0 = today();
  const end = addDays(d0, WEEKS * 7 - 1);
  const back3 = addDays(d0.slice(0, 7) + "-01", -92);
  const [accts, inv, invT, pinv, pinvT, chq, pay, exp, budgets, settings] = await Promise.all([
    db.from("account_balances").select("currency, balance"),
    db.from("invoices").select("id, no, day, due_date, currency, customer:customers(name)").eq("cancelled", false),
    db.from("invoice_totals").select("invoice_id, balance").gt("balance", 0),
    db.from("purchase_invoices").select("id, no, day, due_date, currency, supplier:suppliers(name)"),
    db.from("purchase_totals").select("invoice_id, balance").gt("balance", 0),
    db.from("cheques").select("id, direction, no, amount, currency, due_date, invoice_id, purchase_invoice_id, party").in("status", ["pending", "deposited"]),
    db.from("monthly_payroll").select("month, currency, earned, bonus, deduction").gte("month", back3),
    db.from("expenses").select("day, amount, currency").gte("day", back3).lt("day", d0.slice(0, 7) + "-01"),
    db.from("expense_budgets").select("monthly, currency"),
    db.from("settings").select("usd_rate").eq("id", 1).maybeSingle(),
  ]);
  const rate = Number(settings.data?.usd_rate ?? 1500);
  const iqd = (v: unknown, cur: string) => (cur === "USD" ? Number(v ?? 0) * rate : Number(v ?? 0));
  const start = (accts.data ?? []).reduce((s, a) => s + iqd(a.balance, a.currency), 0);

  const ins: Item[] = [];
  const outs: Item[] = [];
  // الصكوك المعلقة تنحسب بموعدها، وتنطرح من رصيد فاتورتها حتى ما تنحسب مرتين
  const chqOnInv = new Map<string, number>();
  for (const c of chq.data ?? []) {
    const key = c.direction === "in" ? c.invoice_id : c.purchase_invoice_id;
    if (key) chqOnInv.set(key, (chqOnInv.get(key) ?? 0) + Number(c.amount));
    (c.direction === "in" ? ins : outs).push({ day: c.due_date, label: `صك ${c.no}${c.party ? " · " + c.party : ""}`, amount: iqd(c.amount, c.currency), href: "/accounts/cheques" });
  }
  const invBal = new Map((invT.data ?? []).map((t) => [t.invoice_id, Number(t.balance)]));
  for (const i of inv.data ?? []) {
    const bal = (invBal.get(i.id) ?? 0) - (chqOnInv.get(i.id) ?? 0);
    if (bal > 0) ins.push({ day: i.due_date ?? i.day, label: `فاتورة #${i.no} · ${(i.customer as unknown as { name: string } | null)?.name ?? ""}`, amount: iqd(bal, i.currency), href: `/sales/invoices/${i.id}` });
  }
  const pBal = new Map((pinvT.data ?? []).map((t) => [t.invoice_id, Number(t.balance)]));
  for (const p of pinv.data ?? []) {
    const bal = (pBal.get(p.id) ?? 0) - (chqOnInv.get(p.id) ?? 0);
    if (bal > 0) outs.push({ day: p.due_date ?? p.day, label: `شراء #${p.no} · ${(p.supplier as unknown as { name: string } | null)?.name ?? ""}`, amount: iqd(bal, p.currency), href: `/purchases/invoices/${p.id}` });
  }
  // الرواتب: معدل الأشهر الكاملة السابقة، تنطى آخر كل شهر
  const pastMonths = new Map<string, number>();
  for (const p of pay.data ?? []) {
    if (p.month >= d0.slice(0, 7) + "-01") continue;
    pastMonths.set(p.month, (pastMonths.get(p.month) ?? 0) + iqd(Number(p.earned) + Number(p.bonus) - Number(p.deduction), p.currency));
  }
  const wage = pastMonths.size ? [...pastMonths.values()].reduce((a, b) => a + b, 0) / pastMonths.size : 0;
  if (wage > 0) {
    for (let m = new Date(d0.slice(0, 7) + "-01T00:00:00Z"); ; m.setUTCMonth(m.getUTCMonth() + 1)) {
      const last = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      if (last > end) break;
      outs.push({ day: last, label: `رواتب ${last.slice(0, 7)} (تقدير)`, amount: Math.round(wage), href: "/payroll" });
    }
  }
  // المصاريف العامة: سقف الميزانية إذا موجود، وإلا معدل آخر 3 أشهر، تتوزع على الأسابيع
  const budgetSum = (budgets.data ?? []).reduce((s, b) => s + iqd(b.monthly, b.currency), 0);
  const expAvg = (exp.data ?? []).reduce((s, e) => s + iqd(e.amount, e.currency), 0) / 3;
  const monthlyExp = budgetSum > 0 ? budgetSum : expAvg;
  const weeklyExp = Math.round((monthlyExp * 12) / 52);

  const weeks = Array.from({ length: WEEKS }, (_, w) => {
    const from = addDays(d0, w * 7);
    const to = addDays(from, 6);
    const inW = (x: Item) => (w === 0 ? x.day <= to : x.day >= from && x.day <= to);
    const i = ins.filter(inW);
    const o = outs.filter(inW);
    return { from, to, i, o, inSum: i.reduce((s, x) => s + x.amount, 0), outSum: o.reduce((s, x) => s + x.amount, 0) + weeklyExp };
  });
  let run = start;
  const rows = weeks.map((w) => ({ ...w, close: (run += w.inSum - w.outSum) }));
  const low = rows.find((r) => r.close < 0);
  const later = ins.filter((x) => x.day > end).reduce((s, x) => s + x.amount, 0);

  return (
    <>
      <div className="bar">
        <h2>التدفق النقدي للأسابيع الجاية</h2>
        <span className="meta">كل المبالغ بالدينار{rate ? ` (الدولار × ${money(rate)})` : ""}</span>
      </div>
      <div className="kpis">
        <div className="kpi"><b>{money(start)}</b><span>الموجود هسه بكل الصناديق</span></div>
        <div className="kpi"><b className={rows[WEEKS - 1].close < 0 ? "tone-bad" : ""}>{money(rows[WEEKS - 1].close)}</b><span>المتوقع بعد {WEEKS} أسابيع</span></div>
        <div className="kpi"><b className={low ? "tone-bad" : "tone-ok"}>{low ? low.from : "ماكو"}</b><span>{low ? "أول أسبوع ينقص بيه الكاش" : "نقص بالكاش"}</span></div>
      </div>
      {low && <div className="alert">انتبه: بأسبوع <span className="num">{low.from}</span> الرصيد ينزل تحت الصفر. سرّع التحصيل أو أجّل تسديد.</div>}

      <div className="tbl">
        <table>
          <thead><tr><th>الأسبوع</th><th className="n">داخل</th><th className="n">طالع</th><th className="n">الرصيد آخر الأسبوع</th></tr></thead>
          <tbody>
            {rows.map((r, idx) => (
              <tr key={r.from}>
                <td><span className="num">{r.from}</span>{idx === 0 ? " (ويا المتأخر)" : ""}</td>
                <td className="n num pos">{money(r.inSum)}</td>
                <td className="n num neg">{money(r.outSum)}</td>
                <td className={`n num ${r.close < 0 ? "neg" : ""}`}><b>{money(r.close)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta">
        الداخل: باقي فواتير الزباين بموعد استحقاقها، والصكوك اللي ما انصرفت. الطالع: باقي فواتير الموردين، الصكوك الصادرة، الرواتب (معدل الأشهر السابقة)،
        والمصاريف العامة <span className="num">{money(weeklyExp)}</span> بالأسبوع ({budgetSum > 0 ? <Link href="/accounts/expenses">من ميزانية المصاريف</Link> : "معدل آخر 3 أشهر"}).
        {later > 0 && <> وبعد {WEEKS} أسابيع اكو <span className="num">{money(later)}</span> مستحقات أخرى.</>}
      </p>

      {rows.slice(0, 2).map((r, idx) => (r.i.length || r.o.length ? (
        <div key={r.from}>
          <h3 className="sec">{idx === 0 ? "هذا الأسبوع والمتأخر" : "الأسبوع الجاي"}</h3>
          <div className="tbl">
            <table>
              <tbody>
                {[...r.i.map((x) => ({ ...x, s: 1 })), ...r.o.map((x) => ({ ...x, s: -1 }))].sort((a, b) => a.day.localeCompare(b.day)).map((x, k) => (
                  <tr key={k}>
                    <td className="num">{x.day}</td>
                    <td>{x.href ? <Link href={x.href}>{x.label}</Link> : x.label}</td>
                    <td>{x.s > 0 ? <span className="pill tone-ok">داخل</span> : <span className="pill tone-bad">طالع</span>}</td>
                    <td className={`n num ${x.s > 0 ? "pos" : "neg"}`}>{money(x.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null))}
    </>
  );
}
