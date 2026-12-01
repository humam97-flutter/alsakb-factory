import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { addDays, money } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { bankExpense, confirmMatches, deleteBankLine, ignoreBankLine, unmatchBankLine } from "../bank-actions";
import { BankUpload } from "./bank-upload";

const WINDOW = 7; // الحركة بالبرنامج والكشف ممكن يختلف تاريخهم لحد أسبوع

type Ledger = { source: string; id: string; day: string; amount: number; description: string };
type Line = { id: string; day: string; amount: number; description: string | null; ref: string | null; balance: number | null; matched_source: string | null; matched_id: string | null };

const SOURCE: Record<string, string> = {
  customer: "قبض", supplier: "تسديد مورد", worker: "راتب/سلفة", expense: "مصروف", entry: "حركة صندوق", build: "بناء",
  partner: "شريك", custody: "عهدة", custody_back: "تسوية عهدة", count: "جرد", retention: "إطلاق تأمينات", ignored: "متجاهل",
};
const dist = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 864e5;

// مطابقة كشف المصرف ويا حركات البرنامج لنفس الحساب
export default async function ReconcilePage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const { data: accts } = await db.from("money_accounts").select("id, name, kind, currency").eq("active", true).order("kind", { ascending: false }).order("name");
  const list = accts ?? [];
  const acc = list.find((a) => a.id === sp.account) ?? list.find((a) => a.kind === "bank") ?? list[0];
  if (!acc) return <div className="empty">ماكو حسابات. أضف الحساب المصرفي من «الصناديق والمصارف».</div>;
  const { data: linesRaw, error } = await db.from("bank_lines").select("*").eq("account_id", acc.id).order("day").order("created_at").limit(2000);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0027 بالأول. ({error.message})</div>;
  const lines = (linesRaw ?? []) as Line[];
  const first = lines[0]?.day, last = lines[lines.length - 1]?.day;
  const [{ data: ledgerRaw }, { data: bal }, { data: after }] = await Promise.all([
    first ? db.from("cash_ledger").select("source, id, day, amount, description").eq("account_id", acc.id).gte("day", addDays(first, -WINDOW)).lte("day", addDays(last!, WINDOW)).order("day").limit(3000) : Promise.resolve({ data: [] }),
    db.from("account_balances").select("balance").eq("id", acc.id).maybeSingle(),
    last ? db.from("cash_ledger").select("amount").eq("account_id", acc.id).gt("day", last).limit(3000) : Promise.resolve({ data: [] }),
  ]);
  const ledger = (ledgerRaw ?? []) as Ledger[];
  const k = (s: string, id: string) => `${s}:${id}`;
  const taken = new Set(lines.filter((l) => l.matched_id).map((l) => k(l.matched_source!, l.matched_id!)));
  const byKey = new Map(ledger.map((g) => [k(g.source, g.id), g]));

  // اقتراح المطابقة: نفس المبلغ بالضبط، وأقرب تاريخ خلال أسبوع
  const open = lines.filter((l) => !l.matched_source);
  const suggestions: { line: Line; g: Ledger }[] = [];
  const used = new Set<string>(taken);
  for (const l of open) {
    const cands = ledger.filter((g) => !used.has(k(g.source, g.id)) && Math.abs(Number(g.amount) - Number(l.amount)) < 0.01 && dist(g.day, l.day) <= WINDOW);
    cands.sort((a, b) => dist(a.day, l.day) - dist(b.day, l.day));
    if (cands[0]) {
      used.add(k(cands[0].source, cands[0].id));
      suggestions.push({ line: l, g: cands[0] });
    }
  }
  const suggested = new Set(suggestions.map((s) => s.line.id));
  const unmatched = open.filter((l) => !suggested.has(l.id));
  const missing = first ? ledger.filter((g) => !used.has(k(g.source, g.id)) && g.day >= first && g.day <= last!) : [];
  const matched = lines.filter((l) => l.matched_source);

  // الرصيد: حسب الكشف (آخر رصيد مكتوب) مقابل البرنامج بنفس اليوم
  const stmtBal = [...lines].reverse().find((l) => l.balance !== null)?.balance ?? null;
  const sysBal = Number(bal?.balance ?? 0) - (after ?? []).reduce((s, a) => s + Number(a.amount), 0);
  const cur = acc.currency;
  const q = `account=${acc.id}`;

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <form className="bar" method="get">
        <h2>مطابقة كشف المصرف</h2>
        <select name="account" defaultValue={acc.id} aria-label="الحساب" style={{ maxWidth: 260 }}>
          {list.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency === "USD" ? "دولار" : "دينار"})</option>)}
        </select>
        <button className="btn ghost sm" type="submit">عرض</button>
        <Link className="btn ghost sm" href={`/accounts/cash?account=${acc.id}`}>دفتر الحساب</Link>
      </form>
      <p className="meta" style={{ marginTop: -6 }}>
        نزّل كشف الحساب من المصرف Excel وارفعه هنا. البرنامج يطابق كل سطر ويا حركة بنفس المبلغ خلال أسبوع، والباقي يطلع لك حتى تعرف شنو ناقص.
      </p>

      {lines.length > 0 && (
        <div className="kpis">
          {stmtBal !== null && <div className="kpi"><b>{money(stmtBal, cur)}</b><span>رصيد الكشف يوم {last}</span></div>}
          <div className="kpi"><b>{money(sysBal, cur)}</b><span>رصيد البرنامج يوم {last}</span></div>
          {stmtBal !== null && <div className="kpi"><b className={Math.abs(stmtBal - sysBal) < 0.5 ? "tone-ok" : "tone-bad"}>{Math.abs(stmtBal - sysBal) < 0.5 ? "متطابق" : money(stmtBal - sysBal, cur)}</b><span>الفرق</span></div>}
          <div className="kpi"><b className={unmatched.length ? "tone-warn" : "tone-ok"}>{unmatched.length}</b><span>بالكشف وما بالبرنامج</span></div>
          <div className="kpi"><b className={missing.length ? "tone-warn" : "tone-ok"}>{missing.length}</b><span>بالبرنامج وما بالكشف</span></div>
        </div>
      )}

      {suggestions.length > 0 && (
        <>
          <h3 className="sec">مطابقات مقترحة ({suggestions.length})</h3>
          <form action={confirmMatches}>
            <input type="hidden" name="account" value={acc.id} />
            <div className="tbl">
              <table>
                <thead><tr><th></th><th>بالكشف</th><th>بالبرنامج</th><th className="n">المبلغ</th></tr></thead>
                <tbody>
                  {suggestions.map(({ line: l, g }) => (
                    <tr key={l.id}>
                      <td><input type="checkbox" name="pair" value={`${l.id}|${g.source}|${g.id}`} defaultChecked aria-label="اعتماد" /></td>
                      <td style={{ whiteSpace: "normal" }}><span className="num">{l.day}</span> · {l.description ?? l.ref ?? ""}</td>
                      <td style={{ whiteSpace: "normal" }}><span className="num">{g.day}</span> · {SOURCE[g.source] ?? g.source}: {g.description}</td>
                      <td className={`n num ${Number(l.amount) < 0 ? "neg" : "pos"}`}>{money(l.amount, cur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="actions"><button className="btn" type="submit">اعتمد المختارة</button></div>
          </form>
        </>
      )}

      {unmatched.length > 0 && (
        <>
          <h3 className="sec">بالكشف وما إلها حركة بالبرنامج ({unmatched.length})</h3>
          <p className="meta" style={{ marginTop: -6 }}>عمولات المصرف سجلها مصروف بضغطة. القبض أو التسديد سجله من صفحته بنفس الحساب، وراح ينطابق وحده.</p>
          <div className="tbl">
            <table>
              <thead><tr><th>التاريخ</th><th>البيان</th><th>المرجع</th><th className="n">المبلغ</th><th></th></tr></thead>
              <tbody>
                {unmatched.map((l) => (
                  <tr key={l.id}>
                    <td className="num">{l.day}</td>
                    <td style={{ whiteSpace: "normal" }}>{l.description}</td>
                    <td>{l.ref}</td>
                    <td className={`n num ${Number(l.amount) < 0 ? "neg" : "pos"}`}>{money(l.amount, cur)}</td>
                    <td>
                      <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                        {Number(l.amount) < 0 && (
                          <form action={bankExpense}>
                            <input type="hidden" name="account" value={acc.id} />
                            <input type="hidden" name="id" value={l.id} />
                            <button className="btn ghost sm" type="submit">عمولة مصرفية</button>
                          </form>
                        )}
                        <form action={ignoreBankLine}>
                          <input type="hidden" name="account" value={acc.id} />
                          <input type="hidden" name="id" value={l.id} />
                          <button className="btn ghost sm" type="submit">تجاهل</button>
                        </form>
                        <form action={deleteBankLine}>
                          <input type="hidden" name="account" value={acc.id} />
                          <input type="hidden" name="id" value={l.id} />
                          <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {missing.length > 0 && (
        <>
          <h3 className="sec">بالبرنامج وما موجودة بالكشف ({missing.length})</h3>
          <p className="meta" style={{ marginTop: -6 }}>غالباً صكوك ما انصرفت بعد، أو حركة انسجلت على الحساب الغلط، أو مبلغ مكتوب غلط.</p>
          <div className="tbl">
            <table>
              <thead><tr><th>التاريخ</th><th>النوع</th><th>البيان</th><th className="n">المبلغ</th></tr></thead>
              <tbody>
                {missing.map((g) => (
                  <tr key={k(g.source, g.id)}>
                    <td className="num">{g.day}</td>
                    <td>{SOURCE[g.source] ?? g.source}</td>
                    <td style={{ whiteSpace: "normal" }}>{g.description}</td>
                    <td className={`n num ${Number(g.amount) < 0 ? "neg" : "pos"}`}>{money(g.amount, cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="sec">رفع كشف جديد</h3>
      <BankUpload account={acc.id} />

      {matched.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary className="meta">المتطابقة ({matched.length})</summary>
          <div className="tbl">
            <table>
              <thead><tr><th>التاريخ</th><th>البيان</th><th>انطابق ويا</th><th className="n">المبلغ</th><th></th></tr></thead>
              <tbody>
                {matched.map((l) => {
                  const g = l.matched_id ? byKey.get(k(l.matched_source!, l.matched_id)) : null;
                  return (
                    <tr key={l.id}>
                      <td className="num">{l.day}</td>
                      <td style={{ whiteSpace: "normal" }}>{l.description ?? l.ref}</td>
                      <td>{SOURCE[l.matched_source!] ?? l.matched_source}{g ? `: ${g.description}` : ""}</td>
                      <td className="n num">{money(l.amount, cur)}</td>
                      <td>
                        <form action={unmatchBankLine}>
                          <input type="hidden" name="account" value={acc.id} />
                          <input type="hidden" name="id" value={l.id} />
                          <button className="btn ghost sm" type="submit">فك</button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {!lines.length && <p className="meta">بعد ما رفعت كشف لهذا الحساب. <Link href={`/accounts/banks?${q}`}>الصناديق والمصارف</Link></p>}
    </>
  );
}
