import Link from "next/link";
import { money } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

type Cur = { IQD: number; USD: number };
type Line = [string, Cur, string?];
const z = (): Cur => ({ IQD: 0, USD: 0 });
const add = (c: Cur, cur: string, v: unknown) => {
  if (cur === "IQD" || cur === "USD") c[cur] += Number(v ?? 0);
  return c;
};

// الميزانية العمومية: شنو عند المعمل، وشنو عليه، والباقي حق الشركاء
export default async function BalanceSheetPage() {
  const db = await supabase();
  const [accts, cust, supp, mats, assets, builds, bt, custody, payroll, partners, settings] = await Promise.all([
    db.from("account_balances").select("currency, balance"),
    db.from("customer_balances").select("currency, balance"),
    db.from("supplier_balances").select("currency, balance"),
    db.from("materials").select("qty, unit_price, currency").gt("qty", 0),
    db.from("asset_values").select("currency, book_value, status").in("status", ["active", "repair"]),
    db.from("build_projects").select("id, currency, asset_id"),
    db.from("build_totals").select("project_id, spent"),
    db.from("custody").select("id, currency, status").eq("status", "open"),
    db.from("monthly_payroll").select("worker_id, currency, balance"),
    db.from("partner_moves").select("kind, currency, amount"),
    db.from("settings").select("usd_rate").eq("id", 1).maybeSingle(),
  ]);
  const openIds = (custody.data ?? []).map((c) => c.id);
  const { data: ct } = openIds.length ? await db.from("custody_totals").select("custody_id, currency, remaining").in("custody_id", openIds) : { data: [] };
  const rate = Number(settings.data?.usd_rate ?? 1500);

  const cash = z(), recv = z(), custAdv = z(), pay = z(), suppAdv = z(), stock = z(), fixed = z(), wip = z(), held = z(), owedWages = z(), workerAdv = z(), cap = z();
  for (const a of accts.data ?? []) add(cash, a.currency, a.balance);
  for (const c of cust.data ?? []) {
    if (Number(c.balance) >= 0) add(recv, c.currency, c.balance);
    else add(custAdv, c.currency, -Number(c.balance));
  }
  for (const s of supp.data ?? []) {
    if (Number(s.balance) >= 0) add(pay, s.currency, s.balance);
    else add(suppAdv, s.currency, -Number(s.balance));
  }
  for (const m of mats.data ?? []) add(stock, m.currency, Number(m.qty) * Number(m.unit_price));
  for (const a of assets.data ?? []) add(fixed, a.currency, a.book_value);
  const spent = new Map((bt.data ?? []).map((b) => [b.project_id, Number(b.spent)]));
  for (const b of builds.data ?? []) if (!b.asset_id) add(wip, b.currency, spent.get(b.id) ?? 0);
  for (const c of ct ?? []) add(held, c.currency, c.remaining);
  const perWorker = new Map<string, Cur>();
  for (const p of payroll.data ?? []) {
    if (!perWorker.has(p.worker_id)) perWorker.set(p.worker_id, z());
    add(perWorker.get(p.worker_id)!, p.currency, p.balance);
  }
  for (const w of perWorker.values())
    for (const k of ["IQD", "USD"] as const) {
      if (w[k] >= 0) owedWages[k] += w[k];
      else workerAdv[k] -= w[k];
    }
  for (const m of partners.data ?? []) add(cap, m.currency, m.kind === "capital" ? m.amount : -Number(m.amount));

  const assetRows: Line[] = [
    ["النقد بالصناديق والمصارف", cash, "/accounts/banks"],
    ["ديون على الزباين", recv, "/accounts/aging"],
    ["دفعات مقدمة للموردين", suppAdv],
    ["المواد بالمخزن (بسعر الشراء)", stock, "/stock/report"],
    ["الأصول بعد الاندثار", fixed, "/assets"],
    ["بناء ما خلص بعد", wip, "/construction"],
    ["فلوس بعهدة الناس", held, "/accounts/custody"],
    ["سلف على العمال", workerAdv, "/payroll"],
  ];
  const liabRows: Line[] = [
    ["ديون للموردين", pay, "/purchases/payments"],
    ["رواتب ما انطت", owedWages, "/payroll"],
    ["دفعات مقدمة من الزباين", custAdv],
  ];
  const sum = (rows: Line[]) => rows.reduce((s, [, c]) => ({ IQD: s.IQD + c.IQD, USD: s.USD + c.USD }), z());
  const A = sum(assetRows);
  const L = sum(liabRows);
  const eq = (c: Cur) => c.IQD + c.USD * rate;
  const net = { IQD: A.IQD - L.IQD, USD: A.USD - L.USD };
  const retained = eq(net) - eq(cap);
  const hasUsd = [...assetRows, ...liabRows].some(([, c]) => c.USD !== 0) || cap.USD !== 0;

  const rows = (list: Line[]) =>
    list
      .filter(([, c]) => c.IQD || c.USD)
      .map(([label, c, href]) => (
        <tr key={label}>
          <td>{href ? <Link href={href}>{label}</Link> : label}</td>
          <td className="n num">{money(c.IQD)}</td>
          {hasUsd && <td className="n num">{c.USD ? money(c.USD, "USD") : "—"}</td>}
          <td className="n num">{money(eq(c))}</td>
        </tr>
      ));
  const head = (
    <thead>
      <tr><th></th><th className="n">دينار</th>{hasUsd && <th className="n">دولار</th>}<th className="n">المجموع بالدينار</th></tr>
    </thead>
  );
  const foot = (c: Cur) => (
    <tfoot>
      <tr><td><b>المجموع</b></td><td className="n num"><b>{money(c.IQD)}</b></td>{hasUsd && <td className="n num"><b>{c.USD ? money(c.USD, "USD") : "—"}</b></td>}<td className="n num"><b>{money(eq(c))}</b></td></tr>
    </tfoot>
  );

  return (
    <>
      <div className="bar">
        <h2>الميزانية العمومية</h2>
        <span className="meta">لحد اليوم{hasUsd ? ` · الدولار بسعر ${money(rate)}` : ""}</span>
      </div>
      <div className="kpis">
        <div className="kpi"><b>{money(eq(A))}</b><span>كل اللي عند المعمل</span></div>
        <div className="kpi"><b>{money(eq(L))}</b><span>كل اللي عليه</span></div>
        <div className="kpi"><b className={eq(net) < 0 ? "tone-bad" : "tone-ok"}>{money(eq(net))}</b><span>صافي قيمة المعمل</span></div>
      </div>

      <h3 className="sec">اللي عند المعمل (الموجودات)</h3>
      <div className="tbl"><table>{head}<tbody>{rows(assetRows)}</tbody>{foot(A)}</table></div>

      <h3 className="sec">اللي على المعمل (المطلوبات)</h3>
      <div className="tbl"><table>{head}<tbody>{rows(liabRows)}</tbody>{foot(L)}</table></div>

      <h3 className="sec">حق الشركاء</h3>
      <div className="tbl">
        <table>
          <tbody>
            <tr><td><Link href="/accounts/partners">رأس المال ناقص السحوبات</Link></td><td className="n num">{money(eq(cap))}</td></tr>
            <tr><td>الأرباح المتراكمة (الباقي)</td><td className={`n num ${retained < 0 ? "neg" : ""}`}>{money(retained)}</td></tr>
          </tbody>
          <tfoot><tr><td><b>صافي قيمة المعمل</b></td><td className="n num"><b>{money(eq(net))}</b></td></tr></tfoot>
        </table>
      </div>
      <p className="meta">
        الأرقام تنحسب وحدها من البرنامج. الصكوك اللي ما انصرفت بعد تبقى ضمن ديون الزباين والموردين. إذا الأرباح المتراكمة طلعت غريبة، غالباً الرصيد الافتتاحي للصندوق أو رأس المال ما مسجلين.
      </p>
    </>
  );
}
