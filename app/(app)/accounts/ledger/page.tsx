import Link from "next/link";
import { type PageProps } from "@/components/ui";
import { buildTrialBalance, CLASS_NAME, classOf, fmtCr, fmtDr, type GlAccount, type TbLine, type TbRow, yearStart } from "@/lib/gl";
import { addDays, money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

const VIEWS: Record<string, string> = { tb: "ميزان المراجعة", is: "قائمة الدخل", bs: "المركز المالي" };

// ميزان المراجعة وقائمة الدخل والمركز المالي، كلها من القيود المزدوجة اللي تنولد وحدها من حركات البرنامج
export default async function LedgerPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const view = sp.view && VIEWS[sp.view] ? sp.view : "tb";
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : yearStart(to);
  const before = addDays(from, -1);
  const db = await supabase();
  const [{ data: accounts, error }, period, all, prior, rTo, rBefore] = await Promise.all([
    db.from("gl_accounts").select("*").order("code"),
    db.rpc("gl_trial_balance", { p_from: from, p_to: to }),
    db.rpc("gl_trial_balance", { p_from: null, p_to: to }),
    db.rpc("gl_trial_balance", { p_from: null, p_to: before }),
    db.rpc("usd_rate_on", { p_day: to }),
    db.rpc("usd_rate_on", { p_day: before }),
  ]);
  if (error || period.error) return <div className="alert">شغّل ملف قاعدة البيانات 0026 بالأول. ({(error ?? period.error)?.message})</div>;
  const accs = (accounts ?? []) as GlAccount[];
  const rate = Number(rTo.data ?? 1500);
  const tb = buildTrialBalance((period.data ?? []) as TbRow[], accs, rate);
  const full = buildTrialBalance((all.data ?? []) as TbRow[], accs, rate);
  const fxPrior = buildTrialBalance((prior.data ?? []) as TbRow[], accs, Number(rBefore.data ?? rate)).fxTotal;
  const name = (code: string) => accs.find((a) => a.code === code)?.name ?? code;
  const q = (extra: Record<string, string>) => "?" + new URLSearchParams({ from, to, ...extra }).toString();

  return (
    <>
      <form className="bar" method="get">
        <h2>القيود والحسابات</h2>
        <label className="row" style={{ gap: 6 }}>من <input type="date" name="from" defaultValue={from} style={{ maxWidth: 160 }} /></label>
        <label className="row" style={{ gap: 6 }}>إلى <input type="date" name="to" defaultValue={to} style={{ maxWidth: 160 }} /></label>
        <span className="seg">
          {Object.entries(VIEWS).map(([k, l]) => (
            <button key={k} type="submit" name="view" value={k} aria-pressed={k === view} className="tone-info">{l}</button>
          ))}
        </span>
        <Link className="btn ghost sm" href={`/accounts/journal${q({})}`}>دفتر اليومية</Link>
        <Link className="btn ghost sm" href="/accounts/chart">دليل الحسابات</Link>
      </form>

      {view === "tb" && <TrialBalance list={tb.list} q={q} name={name} />}
      {view === "is" && <IncomeStatement list={tb.list} fx={full.fxTotal - fxPrior} name={name} q={q} />}
      {view === "bs" && <BalanceSheet list={full.list} name={name} to={to} />}

      <p className="meta">
        كل حركة بالبرنامج (فاتورة، قبض، شراء، تسديد، راتب، مصروف، صرف مخزن، اندثار...) تنولد إلها قيد مدين ودائن وحدها، فما تحتاج تكتب قيود إلا للتسويات.
        الدولار يتحول بسعر يوم كل حركة، والأرصدة النقدية بالدولار تتعدل بسعر {money(rate)} (يوم {to}) والفرق يروح لحساب فروقات الصرف. <Link href="/accounts/fx">أسعار الصرف</Link>
      </p>
    </>
  );
}

function TrialBalance({ list, q, name }: { list: TbLine[]; q: (e: Record<string, string>) => string; name: (c: string) => string }) {
  const rows = list.filter((l) => Math.abs(l.open) + l.debit + l.credit + Math.abs(l.fx) > 0.004);
  const sum = (f: (l: TbLine) => number) => rows.reduce((s, l) => s + f(l), 0);
  const D = sum((l) => fmtDr(l.close)), C = sum((l) => fmtCr(l.close));
  const balanced = Math.abs(D - C) < 1;
  if (!rows.length) return <div className="empty">ماكو حركات لحد هذا التاريخ.</div>;
  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{money(D)}</b><span>مجموع الأرصدة المدينة</span></div>
        <div className="kpi"><b>{money(C)}</b><span>مجموع الأرصدة الدائنة</span></div>
        <div className="kpi"><b className={balanced ? "tone-ok" : "tone-bad"}>{balanced ? "متوازن" : money(D - C)}</b><span>{balanced ? "المدين يساوي الدائن" : "الفرق"}</span></div>
      </div>
      <div className="tbl">
        <table>
          <thead>
            <tr>
              <th>الرمز</th><th>الحساب</th><th className="n">أول المدة</th><th className="n">مدين</th><th className="n">دائن</th><th className="n">فرق صرف</th>
              <th className="n">الرصيد مدين</th><th className="n">الرصيد دائن</th>
            </tr>
          </thead>
          <tbody>
            {["1", "2", "3", "4"].map((k) => {
              const cls = rows.filter((l) => classOf(l.code) === k);
              if (!cls.length) return null;
              return [
                <tr key={k}><td colSpan={8}><b>{k} · {CLASS_NAME[k]}</b></td></tr>,
                ...cls.map((l) => (
                  <tr key={l.code}>
                    <td className="num">{l.code}</td>
                    <td><Link href={`/accounts/ledger/${l.code}${q({})}`}>{l.account?.name ?? name(l.code)}</Link>{l.usd ? <span className="meta"> · {money(l.usd, "USD")}</span> : null}</td>
                    <td className="n num">{l.open ? money(l.open) : "—"}</td>
                    <td className="n num">{l.debit ? money(l.debit) : "—"}</td>
                    <td className="n num">{l.credit ? money(l.credit) : "—"}</td>
                    <td className="n num">{l.fx ? money(l.fx) : "—"}</td>
                    <td className="n num">{fmtDr(l.close) ? money(fmtDr(l.close)) : ""}</td>
                    <td className="n num">{fmtCr(l.close) ? money(fmtCr(l.close)) : ""}</td>
                  </tr>
                )),
              ];
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}><b>المجموع</b></td>
              <td className="n num"><b>{money(sum((l) => l.debit))}</b></td>
              <td className="n num"><b>{money(sum((l) => l.credit))}</b></td>
              <td></td>
              <td className="n num"><b>{money(D)}</b></td>
              <td className="n num"><b>{money(C)}</b></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}

function IncomeStatement({ list, fx, name, q }: { list: TbLine[]; fx: number; name: (c: string) => string; q: (e: Record<string, string>) => string }) {
  // حركة الفترة بس (بدون أول المدة)، وفرق الصرف اللي صار خلال الفترة
  const move = (l: TbLine) => l.debit - l.credit;
  const rev = list.filter((l) => classOf(l.code) === "4" && Math.abs(move(l)) > 0.004);
  const exp = list.filter((l) => classOf(l.code) === "3" && l.code !== "38" && Math.abs(move(l)) > 0.004);
  const fxLine = (list.find((l) => l.code === "38") ? move(list.find((l) => l.code === "38")!) : 0) - fx;
  const R = -rev.reduce((s, l) => s + move(l), 0);
  const E = exp.reduce((s, l) => s + move(l), 0) + fxLine;
  const P = R - E;
  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{money(R)}</b><span>صافي الإيرادات</span></div>
        <div className="kpi"><b>{money(E)}</b><span>المصروفات</span></div>
        <div className="kpi"><b className={P < 0 ? "tone-bad" : "tone-ok"}>{money(P)}</b><span>{R ? `صافي الربح (${Math.round((P / R) * 100)}%)` : "صافي الربح"}</span></div>
      </div>
      <div className="tbl">
        <table>
          <tbody>
            <tr><td colSpan={2}><b>الإيرادات</b></td></tr>
            {rev.map((l) => (
              <tr key={l.code}><td><Link href={`/accounts/ledger/${l.code}${q({})}`}>{l.code} · {name(l.code)}</Link></td><td className="n num">{money(-move(l))}</td></tr>
            ))}
            <tr><td><b>صافي الإيرادات</b></td><td className="n num"><b>{money(R)}</b></td></tr>
            <tr><td colSpan={2}><b>المصروفات</b></td></tr>
            {exp.map((l) => (
              <tr key={l.code}><td><Link href={`/accounts/ledger/${l.code}${q({})}`}>{l.code} · {name(l.code)}</Link></td><td className="n num">{money(move(l))}</td></tr>
            ))}
            {Math.abs(fxLine) > 0.5 && <tr><td>38 · {name("38")} {fxLine < 0 ? "(ربح)" : "(خسارة)"}</td><td className="n num">{money(fxLine)}</td></tr>}
            <tr><td><b>مجموع المصروفات</b></td><td className="n num"><b>{money(E)}</b></td></tr>
          </tbody>
          <tfoot><tr><td><b>صافي الربح (الخسارة)</b></td><td className={`n num ${P < 0 ? "neg" : "pos"}`}><b>{money(P)}</b></td></tr></tfoot>
        </table>
      </div>
    </>
  );
}

function BalanceSheet({ list, name, to }: { list: TbLine[]; name: (c: string) => string; to: string }) {
  const nz = (l: TbLine) => Math.abs(l.close) > 0.5;
  const assets = list.filter((l) => classOf(l.code) === "1" && nz(l));
  const liab = list.filter((l) => classOf(l.code) === "2" && l.account?.kind === "liability" && nz(l));
  const equity = list.filter((l) => classOf(l.code) === "2" && l.account?.kind !== "liability" && nz(l));
  const profit = -list.filter((l) => ["3", "4"].includes(classOf(l.code))).reduce((s, l) => s + l.close, 0);
  const A = assets.reduce((s, l) => s + l.close, 0);
  const L = -liab.reduce((s, l) => s + l.close, 0);
  const Q = -equity.reduce((s, l) => s + l.close, 0) + profit;
  const row = (l: TbLine, sign: 1 | -1) => (
    <tr key={l.code}>
      <td><Link href={`/accounts/ledger/${l.code}?to=${to}`}>{l.code} · {name(l.code)}</Link></td>
      <td className={`n num ${sign * l.close < 0 ? "neg" : ""}`}>{money(sign * l.close)}</td>
    </tr>
  );
  return (
    <>
      <div className="kpis">
        <div className="kpi"><b>{money(A)}</b><span>الموجودات</span></div>
        <div className="kpi"><b>{money(L)}</b><span>المطلوبات</span></div>
        <div className="kpi"><b className={Math.abs(A - L - Q) < 1 ? "tone-ok" : "tone-bad"}>{money(Q)}</b><span>حقوق الملكية{Math.abs(A - L - Q) < 1 ? " (متوازنة)" : ""}</span></div>
      </div>
      <h3 className="sec">الموجودات</h3>
      <div className="tbl"><table><tbody>{assets.map((l) => row(l, 1))}</tbody><tfoot><tr><td><b>المجموع</b></td><td className="n num"><b>{money(A)}</b></td></tr></tfoot></table></div>
      <h3 className="sec">المطلوبات</h3>
      <div className="tbl"><table><tbody>{liab.map((l) => row(l, -1))}</tbody><tfoot><tr><td><b>المجموع</b></td><td className="n num"><b>{money(L)}</b></td></tr></tfoot></table></div>
      <h3 className="sec">حقوق الملكية</h3>
      <div className="tbl">
        <table>
          <tbody>
            {equity.map((l) => row(l, -1))}
            <tr><td>الأرباح (من القيود لحد {to})</td><td className={`n num ${profit < 0 ? "neg" : ""}`}>{money(profit)}</td></tr>
          </tbody>
          <tfoot><tr><td><b>المجموع</b></td><td className="n num"><b>{money(Q)}</b></td></tr></tfoot>
        </table>
      </div>
      <p className="meta">الموجودات = المطلوبات + حقوق الملكية. الصفحة القديمة <Link href="/accounts/balance">الميزانية العمومية</Link> تحسب نفس الشي بطريقة مختصرة، وممكن تختلف شوية لأن هاي تحسب الدولار بسعر يوم كل حركة.</p>
    </>
  );
}
