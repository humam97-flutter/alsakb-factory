import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Input, type IdPageProps } from "@/components/ui";
import { EXPENSE_CATEGORIES, money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteCustody, deleteCustodyExpense, reopenCustody, saveCustodyExpense, settleCustody } from "../../plus-actions";

export default async function CustodyItemPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: c }, { data: t }, { data: exps }] = await Promise.all([
    db.from("custody").select("*").eq("id", id).maybeSingle(),
    db.from("custody_totals").select("*").eq("custody_id", id).maybeSingle(),
    db.from("expenses").select("*").eq("custody_id", id).order("day"),
  ]);
  if (!c) notFound();
  const open = c.status === "open";
  const remaining = Number(t?.amount ?? c.amount) - Number(t?.spent ?? 0);
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>عهدة #{c.no} · {c.person}</h2>
        {open ? <span className="pill tone-warn">مفتوحة</span> : <span className="pill tone-ok">مسوّاة <span className="num">{c.settled_on}</span></span>}
        <Link className="btn ghost sm" href="/accounts/custody">كل العهد</Link>
      </div>
      {c.purpose && <p className="meta" style={{ marginTop: -6 }}>{c.purpose}</p>}
      <div className="kpis">
        <div className="kpi"><b>{money(c.amount, c.currency)}</b><span>استلم بتاريخ <span className="num">{c.day}</span></span></div>
        <div className="kpi"><b>{money(t?.spent, c.currency)}</b><span>صرف بوصولات</span></div>
        <div className="kpi"><b className={remaining < 0 ? "tone-bad" : ""}>{money(remaining, c.currency)}</b><span>{remaining < 0 ? "صرف أكثر من العهدة (إله)" : "الباقي عنده"}</span></div>
        {!open && <div className="kpi"><b>{money(c.returned, c.currency)}</b><span>{Number(c.returned) >= 0 ? "رجّع للصندوق" : "انطيناه الفرق"}</span></div>}
      </div>

      <h3 className="sec">الوصولات</h3>
      {!exps?.length ? (
        <div className="empty">ماكو وصولات بعد.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>ملاحظة</th><th className="n">المبلغ</th><th></th></tr></thead>
            <tbody>
              {exps.map((e) => (
                <tr key={e.id}>
                  <td className="num">{e.day}</td>
                  <td>{e.category}</td>
                  <td style={{ whiteSpace: "normal" }}>{e.note}</td>
                  <td className="n num">{money(e.amount, e.currency)}</td>
                  <td>
                    {open && (
                      <form action={deleteCustodyExpense}>
                        <input type="hidden" name="id" value={e.id} />
                        <input type="hidden" name="custody_id" value={c.id} />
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

      {open ? (
        <>
          <form action={saveCustodyExpense} className="panel" style={{ marginTop: 10 }}>
            <input type="hidden" name="custody_id" value={c.id} />
            <datalist id="expense-cats">{EXPENSE_CATEGORIES.map((x) => <option key={x} value={x} />)}</datalist>
            <div className="fields">
              <Input name="category" label="نوع المصروف" list="expense-cats" required />
              <Input name="amount" label="مبلغ الوصل" type="number" required />
              <Input name="day" label="التاريخ" type="date" value={today()} />
              <Input name="note" label="شنو اشترى" />
            </div>
            <div className="actions"><button className="btn" type="submit">+ وصل</button></div>
          </form>

          <h3 className="sec">تسوية العهدة</h3>
          <form action={settleCustody} className="panel">
            <input type="hidden" name="id" value={c.id} />
            <p className="meta">
              {remaining >= 0 ? "الباقي اللي يرجعه للصندوق" : "صرف أكثر من العهدة، فالفرق ننطيه إله من الصندوق"}: <span className="num">{money(Math.abs(remaining), c.currency)}</span>. إذا رجّع مبلغ غيره اكتبه.
            </p>
            <div className="fields">
              <Input name="returned" label="رجّع للصندوق (بالسالب إذا انطيناه)" type="number" value={remaining} />
              <Input name="day" label="تاريخ التسوية" type="date" value={today()} />
            </div>
            <div className="actions"><button className="btn" type="submit">تسوية وإغلاق</button></div>
          </form>
          {!exps?.length && (
            <form action={deleteCustody} style={{ marginTop: 12 }}>
              <input type="hidden" name="id" value={c.id} />
              <button className="btn ghost sm" type="submit">حذف العهدة (إذا انسجلت غلط)</button>
            </form>
          )}
        </>
      ) : (
        <form action={reopenCustody} style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={c.id} />
          <button className="btn ghost sm" type="submit">إعادة فتح العهدة</button>
        </form>
      )}
    </>
  );
}
