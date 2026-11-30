import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountSelect } from "@/components/account-select";
import { Alert, Input, Pill, Select, type IdPageProps } from "@/components/ui";
import { BUILD_CATEGORY, BUILD_STATUS, CURRENCIES, money, num, PAY_METHOD, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteEntry, deleteProject, projectToAsset, saveEntry } from "../actions";
import { ProjectForm } from "../project-form";

export default async function BuildProjectPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: p }, { data: entries }] = await Promise.all([
    db.from("build_projects").select("*").eq("id", id).maybeSingle(),
    db.from("build_entries").select("*").eq("project_id", id).order("day", { ascending: false }).order("created_at", { ascending: false }),
  ]);
  if (!p) notFound();
  const rows = entries ?? [];
  const mine = rows.filter((e) => e.currency === p.currency);
  const other = rows.filter((e) => e.currency !== p.currency);
  const spent = mine.reduce((s, e) => s + Number(e.amount), 0);
  const otherSum = other.reduce((s, e) => s + Number(e.amount), 0);
  const byCat = Object.keys(BUILD_CATEGORY)
    .map((k) => [k, mine.filter((e) => e.category === k).reduce((s, e) => s + Number(e.amount), 0)] as const)
    .filter(([, v]) => v > 0);
  const budget = p.budget !== null ? Number(p.budget) : null;
  const pct = budget ? Math.round((spent / budget) * 100) : null;
  const otherCur = p.currency === "USD" ? "IQD" : "USD";

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>{p.name}</h2>
        <span className="meta num">#{p.no}</span>
        <Pill map={BUILD_STATUS} value={p.status} />
        {p.asset_id && <Link className="btn ghost sm" href={`/assets/${p.asset_id}`}>الأصل</Link>}
        <Link className="btn ghost sm" href="/construction">كل المشاريع</Link>
      </div>
      <div className="kpis">
        <div className="kpi"><b>{budget !== null ? money(budget, p.currency) : "—"}</b><span>الميزانية</span></div>
        <div className="kpi"><b>{money(spent, p.currency)}</b><span>{pct !== null ? `المصروف (${pct}% من الميزانية)` : "المصروف"}</span></div>
        <div className="kpi"><b className={budget !== null && budget - spent < 0 ? "neg" : ""}>{budget !== null ? money(budget - spent, p.currency) : "—"}</b><span>الباقي من الميزانية</span></div>
        {otherSum > 0 && <div className="kpi"><b>{money(otherSum, otherCur)}</b><span>مصروف بالعملة الثانية</span></div>}
      </div>

      {byCat.length > 0 && (
        <>
          <h3 className="sec">المصروف حسب النوع</h3>
          <div className="tbl">
            <table>
              <thead><tr><th>النوع</th><th className="n">المبلغ</th><th className="n">النسبة</th></tr></thead>
              <tbody>
                {byCat.map(([k, v]) => (
                  <tr key={k}><td>{BUILD_CATEGORY[k]}</td><td className="n num">{money(v, p.currency)}</td><td className="n num">{Math.round((v / spent) * 100)}%</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!p.asset_id && (
        <>
          <h3 className="sec">تسجيل مصروف</h3>
          <form action={saveEntry} className="panel">
            <input type="hidden" name="project_id" value={p.id} />
            <div className="fields">
              <Select name="category" label="النوع" options={BUILD_CATEGORY} value="materials" blank={false} />
              <Input name="description" label="البيان (مثلاً: حديد تسليح، صب سقف، أجور خلفة)" full required />
              <Input name="qty" label="الكمية" type="number" />
              <Input name="unit" label="الوحدة" />
              <Input name="amount" label="المبلغ" type="number" required />
              <Select name="currency" label="العملة" options={CURRENCIES} value={p.currency} blank={false} />
              <Input name="payee" label="المستلم (مورد، مقاول، عامل)" value={p.contractor} />
              <Select name="method" label="طريقة الدفع" options={PAY_METHOD} value="cash" blank={false} />
              <Input name="day" label="التاريخ" type="date" value={today()} />
              <AccountSelect />
              <Input name="note" label="ملاحظة" full />
            </div>
            <div className="actions"><button className="btn" type="submit">تسجيل</button></div>
          </form>
        </>
      )}

      <h3 className="sec">المصاريف</h3>
      {!rows.length ? (
        <div className="empty">ماكو مصاريف بعد.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>البيان</th><th className="n">الكمية</th><th>المستلم</th><th className="n">المبلغ</th><th>الدفع</th><th></th></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="num">{e.day}</td>
                  <td>{BUILD_CATEGORY[e.category]}</td>
                  <td style={{ whiteSpace: "normal" }}>{e.description}{e.note ? <span className="meta"> · {e.note}</span> : null}</td>
                  <td className="n">{e.qty !== null ? <><span className="num">{num(e.qty)}</span> {e.unit}</> : ""}</td>
                  <td>{e.payee}</td>
                  <td className="n num">{money(e.amount, e.currency)}</td>
                  <td>{PAY_METHOD[e.method]}</td>
                  <td>
                    {!p.asset_id && (
                      <form action={deleteEntry}>
                        <input type="hidden" name="id" value={e.id} />
                        <input type="hidden" name="project_id" value={p.id} />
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

      {!p.asset_id && spent > 0 && (
        <>
          <h3 className="sec">خلص البناء؟ حوّله أصل</h3>
          <form action={projectToAsset} className="panel">
            <input type="hidden" name="id" value={p.id} />
            <p className="meta">
              كلفة البناء كلها (<span className="num">{money(spent, p.currency)}</span>) تصير أصل «مباني وإنشاءات»، وتنقسم على عمره بالسنين وتنحسب اندثار كل شهر بالتقرير الشهري.
              بعدها ما تكدر تضيف مصاريف على المشروع.
            </p>
            <div className="fields">
              <Input name="day" label="تاريخ الانتهاء" type="date" value={p.end_day ?? today()} />
              <Input name="life_years" label="العمر الإنتاجي (سنة)" type="number" value={25} />
            </div>
            <div className="actions"><button className="btn" type="submit">تحويل لأصل</button></div>
          </form>
        </>
      )}

      <h3 className="sec">بيانات المشروع</h3>
      <ProjectForm p={p} />

      {!p.asset_id && (
        <form action={deleteProject} className="panel" style={{ marginTop: 16 }}>
          <input type="hidden" name="id" value={p.id} />
          <label className="row" style={{ fontSize: 13 }}><input type="checkbox" name="confirm" value="yes" style={{ width: "auto" }} /> أكيد أريد أحذف المشروع وكل مصاريفه</label>
          <div className="actions"><button className="btn ghost" type="submit">حذف المشروع</button></div>
        </form>
      )}
    </>
  );
}
