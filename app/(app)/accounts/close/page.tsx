import { Alert, type PageProps } from "@/components/ui";
import { getMe } from "@/lib/auth";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { setLock } from "../plus-actions";

const monthEnd = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
const prevYm = (ym: string) => {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 2, 1));
  return d.toISOString().slice(0, 7);
};

// قفل الشهر: بعد ما يخلص المحاسب الشهر يقفله، فما أحد يعدل أو يحذف حركاته
export default async function ClosePage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const { data: s, error } = await db.from("settings").select("locked_until").eq("id", 1).maybeSingle();
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0023 بالأول. ({error.message})</div>;
  const lk: string | null = s?.locked_until ?? null;
  const cur = today().slice(0, 7);
  // الشهر اللي بعد آخر قفل، بشرط يكون خلص
  const cand = !lk ? monthEnd(prevYm(cur)) : lk === monthEnd(lk.slice(0, 7)) ? monthEnd(addMonth(lk.slice(0, 7))) : monthEnd(lk.slice(0, 7));
  const nextToClose = cand.slice(0, 7) <= prevYm(cur) ? cand : null;
  const { data: pnl } = nextToClose ? await db.from("monthly_pnl").select("*").eq("month", nextToClose.slice(0, 7) + "-01") : { data: null };
  const manager = me.role === "manager";

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>قفل الشهر</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>
        لما تخلص مراجعة الشهر اقفله. بعدها ما أحد يكدر يضيف أو يعدل أو يحذف أي حركة تاريخها قبل القفل: فواتير، مقبوضات، تسديدات، مصاريف، صندوق، رواتب، حضور، مخزن.
        المحاسب يقفل، وفتح شهر مقفول للمدير بس.
      </p>
      <div className="kpis">
        <div className="kpi"><b className={lk ? "tone-ok" : "tone-warn"}>{lk ?? "ماكو قفل"}</b><span>الحسابات مقفولة لحد</span></div>
      </div>

      {nextToClose ? (
        <form action={setLock} className="panel">
          <input type="hidden" name="until" value={nextToClose} />
          <b>الشهر الجاهز للقفل: <span className="num">{nextToClose.slice(0, 7)}</span></b>
          {pnl?.length ? (
            <ul className="meta" style={{ margin: "8px 0" }}>
              {pnl.map((p) => (
                <li key={p.currency}>
                  الإيراد <span className="num">{money(p.revenue, p.currency)}</span>، الربح <span className="num">{money(p.profit, p.currency)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="meta">ماكو حركات مسجلة بهذا الشهر.</p>
          )}
          <p className="meta">قبل القفل: تأكد إن جرد الصندوق مطابق، والصكوك محدثة، والرواتب مسجلة.</p>
          <div className="actions"><button className="btn" type="submit">قفل لحد <span className="num">{nextToClose}</span></button></div>
        </form>
      ) : (
        <div className="empty">كل الأشهر اللي خلصت مقفولة. الشهر الحالي ينقفل بعد ما يخلص.</div>
      )}

      {manager && lk && (
        <>
          <h3 className="sec">فتح شهر (للمدير)</h3>
          <form action={setLock} className="panel row" style={{ gap: 8, flexWrap: "wrap" }}>
            <select name="until" defaultValue={monthEnd(prevYm(lk.slice(0, 7)))} aria-label="يبقى مقفول لحد">
              {[1, 2, 3, 6, 12].map((n) => {
                let ym = lk.slice(0, 7);
                for (let k = 0; k < n; k++) ym = prevYm(ym);
                return <option key={n} value={monthEnd(ym)}>يبقى مقفول لحد {monthEnd(ym)}</option>;
              })}
              <option value="">فتح كل الأشهر</option>
            </select>
            <button className="btn ghost" type="submit">فتح</button>
          </form>
        </>
      )}
    </>
  );
}

function addMonth(ym: string) {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 1));
  return d.toISOString().slice(0, 7);
}
