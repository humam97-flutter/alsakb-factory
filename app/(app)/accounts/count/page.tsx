import { Alert, type PageProps } from "@/components/ui";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteCashCount, saveCashCount } from "../plus-actions";

export default async function CashCountPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: accts }, { data: counts, error }] = await Promise.all([
    db.from("account_balances").select("*").eq("kind", "cash").eq("active", true).order("is_default", { ascending: false }).order("name"),
    db.from("cash_counts").select("*").order("day", { ascending: false }).order("created_at", { ascending: false }).limit(60),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0023 بالأول. ({error.message})</div>;
  const name = new Map((accts ?? []).map((a) => [a.id, a.name]));
  const d = today();
  const doneToday = new Set((counts ?? []).filter((c) => c.day === d).map((c) => c.account_id));
  const shortMonth = (counts ?? []).filter((c) => c.day.slice(0, 7) === d.slice(0, 7) && c.currency === "IQD").reduce((s, c) => s + Number(c.diff), 0);
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>جرد الصندوق</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>
        آخر الدوام عد النقد الموجود فعلاً واكتبه. البرنامج يقارنه بالرصيد المفروض، والفرق (زيادة أو نقص) ينسجل حركة بالصندوق حتى يبقى الرصيد مطابق.
      </p>
      <div className="kpis">
        <div className="kpi"><b className={shortMonth < 0 ? "tone-bad" : ""}>{money(shortMonth)}</b><span>فروقات الجرد هذا الشهر (دينار)</span></div>
      </div>
      <div className="kinds-grid">
        {(accts ?? []).map((a) => (
          <form key={a.id} action={saveCashCount} className="panel kind-card">
            <input type="hidden" name="account_id" value={a.id} />
            <div className="row between">
              <b>{a.name}</b>
              {doneToday.has(a.id) ? <span className="pill tone-ok">انجرد اليوم</span> : <span className="pill tone-warn">ما انجرد اليوم</span>}
            </div>
            <span className="meta">الرصيد المفروض: <span className="num">{money(a.balance, a.currency)}</span></span>
            <div className="fields" style={{ gridTemplateColumns: "1fr" }}>
              <label>النقد الموجود فعلاً<input name="counted" type="number" step="any" inputMode="decimal" required /></label>
              <label>ملاحظة<input name="note" /></label>
            </div>
            <div className="actions"><button className="btn" type="submit">تسجيل الجرد</button></div>
          </form>
        ))}
      </div>

      <h3 className="sec">الجرودات السابقة</h3>
      {!counts?.length ? (
        <div className="empty">ماكو جرد بعد.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th>الصندوق</th><th className="n">المفروض</th><th className="n">الموجود</th><th className="n">الفرق</th><th>ملاحظة</th><th></th></tr></thead>
            <tbody>
              {counts.map((c) => (
                <tr key={c.id}>
                  <td className="num">{c.day}</td>
                  <td>{name.get(c.account_id) ?? "—"}</td>
                  <td className="n num">{money(c.expected, c.currency)}</td>
                  <td className="n num">{money(c.counted, c.currency)}</td>
                  <td className={`n num ${Number(c.diff) < 0 ? "neg" : Number(c.diff) > 0 ? "pos" : ""}`}>{Number(c.diff) === 0 ? "مطابق" : money(c.diff, c.currency)}</td>
                  <td style={{ whiteSpace: "normal" }}>{c.note}</td>
                  <td>
                    <form action={deleteCashCount}>
                      <input type="hidden" name="id" value={c.id} />
                      <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                    </form>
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
