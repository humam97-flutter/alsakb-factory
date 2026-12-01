import Link from "next/link";
import { Alert, Input, type PageProps } from "@/components/ui";
import { can, getMe, requireRole } from "@/lib/auth";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { runSocialSecurity, saveSsRates } from "../ss-actions";

// الضمان الاجتماعي: حصة العامل (تنخصم من راتبه) وحصة المعمل (مصروف)، والمجموع يندفع لدائرة الضمان
export default async function SocialSecurityPage({ searchParams }: PageProps) {
  await requireRole(can.finance);
  const me = await getMe();
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today().slice(0, 7);
  const first = `${month}-01`;
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const db = await supabase();
  const [{ data: st, error }, { data: lines }, { data: insured }, { data: payroll }, { data: paid }] = await Promise.all([
    db.from("settings").select("ss_employee_pct, ss_employer_pct").eq("id", 1).maybeSingle(),
    db.from("ss_lines").select("*, worker:workers(full_name)").eq("month", first),
    db.from("worker_wages").select("worker_id, ss_base, currency, worker:workers(full_name, active)").eq("ss_insured", true),
    db.from("monthly_payroll").select("worker_id, earned").eq("month", first),
    db.from("expenses").select("amount, currency, day").eq("category", "الضمان الاجتماعي").gte("day", first).lt("day", next),
  ]);
  if (error || !st) return <div className="alert">شغّل ملف قاعدة البيانات 0026 بالأول. ({error?.message})</div>;
  const emp = Number(st.ss_employee_pct), empr = Number(st.ss_employer_pct);
  const earned = new Map((payroll ?? []).map((p) => [p.worker_id, Number(p.earned)]));
  const done = (lines ?? []).length > 0;
  // قبل الاحتساب: معاينة من بيانات العمال المضمونين
  const preview = (insured ?? []).map((w) => {
    const base = w.ss_base !== null ? Number(w.ss_base) : earned.get(w.worker_id) ?? 0;
    return { id: w.worker_id, name: (w.worker as unknown as { full_name: string } | null)?.full_name ?? "", base, employee: Math.round((base * emp) / 100), employer: Math.round((base * empr) / 100), currency: w.currency };
  });
  const rows = done
    ? (lines ?? []).map((l) => ({ id: l.worker_id, name: (l.worker as { full_name: string } | null)?.full_name ?? "", base: Number(l.base), employee: Number(l.employee), employer: Number(l.employer), currency: l.currency }))
    : preview.filter((p) => p.base > 0);
  const tot = (k: "base" | "employee" | "employer") => rows.reduce((s, r) => s + r[k], 0);
  const paidSum = (paid ?? []).reduce((s, p) => s + Number(p.amount), 0);

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <form className="bar" method="get">
        <h2>الضمان الاجتماعي</h2>
        <input type="month" name="month" defaultValue={month} aria-label="الشهر" style={{ maxWidth: 180 }} />
        <button className="btn ghost sm" type="submit">عرض</button>
        <Link className="btn ghost sm" href={`/payroll?month=${month}`}>الرواتب</Link>
      </form>
      <p className="meta" style={{ marginTop: -6 }}>
        العامل المضمون تنخصم منه {emp}% من راتبه، والمعمل يدفع {empr}% فوقها. حدد العمال المضمونين من صفحة كل عامل. بعد الاحتساب، سجّل الدفع لدائرة الضمان كمصروف نوعه «الضمان الاجتماعي».
      </p>
      <div className="kpis">
        <div className="kpi"><b>{rows.length}</b><span>عامل مضمون</span></div>
        <div className="kpi"><b>{money(tot("employee"))}</b><span>حصة العمال ({emp}%)</span></div>
        <div className="kpi"><b>{money(tot("employer"))}</b><span>حصة المعمل ({empr}%)</span></div>
        <div className="kpi"><b>{money(tot("employee") + tot("employer"))}</b><span>المستحق لدائرة الضمان{paidSum ? ` · مدفوع ${money(paidSum)}` : ""}</span></div>
      </div>

      {!rows.length ? (
        <div className="empty">ماكو عمال مضمونين. افتح صفحة العامل واختار «مشمول بالضمان الاجتماعي: نعم».</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>العامل</th><th className="n">الراتب المضمون</th><th className="n">حصة العامل</th><th className="n">حصة المعمل</th><th className="n">المجموع</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/workers/${r.id}`}>{r.name}</Link></td>
                  <td className="n num">{money(r.base, r.currency)}</td>
                  <td className="n num">{money(r.employee, r.currency)}</td>
                  <td className="n num">{money(r.employer, r.currency)}</td>
                  <td className="n num">{money(r.employee + r.employer, r.currency)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td><b>المجموع</b></td><td className="n num"><b>{money(tot("base"))}</b></td><td className="n num"><b>{money(tot("employee"))}</b></td><td className="n num"><b>{money(tot("employer"))}</b></td><td className="n num"><b>{money(tot("employee") + tot("employer"))}</b></td></tr>
            </tfoot>
          </table>
        </div>
      )}

      <form action={runSocialSecurity} className="actions">
        <input type="hidden" name="month" value={month} />
        <span className={`pill tone-${done ? "ok" : "warn"}`}>{done ? "محتسب لهذا الشهر" : "معاينة، ما انحسب بعد"}</span>
        <button className="btn" type="submit" data-confirm={done ? "يعيد الاحتساب ويبدل الخصومات القديمة لهذا الشهر. تكمل؟" : "تنخصم حصة كل عامل من راتب هذا الشهر. تكمل؟"}>
          {done ? "أعد الاحتساب" : "احسب واخصم من الرواتب"}
        </button>
      </form>

      {me.role === "manager" && (
        <>
          <h3 className="sec">النسب</h3>
          <form action={saveSsRates} className="panel">
            <input type="hidden" name="month" value={month} />
            <div className="fields">
              <Input name="ss_employee_pct" label="حصة العامل %" type="number" value={emp} />
              <Input name="ss_employer_pct" label="حصة المعمل %" type="number" value={empr} />
            </div>
            <div className="actions"><button className="btn ghost" type="submit">حفظ النسب</button></div>
          </form>
          <p className="meta">تأكد من النسب الحالية مع دائرة الضمان أو محاسبكم، لأن القانون يحدد نسب مختلفة حسب نوع النشاط.</p>
        </>
      )}
    </>
  );
}
