import Link from "next/link";
import { AccountSelect } from "@/components/account-select";
import { Alert, Input, Select, type PageProps } from "@/components/ui";
import { CURRENCIES, money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { saveCustody } from "../plus-actions";

export default async function CustodyPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const showAll = sp.all === "1";
  let q = db.from("custody").select("*").order("no", { ascending: false }).limit(200);
  if (!showAll) q = q.eq("status", "open");
  const [{ data: rows, error }, { data: totals }, { data: workers }] = await Promise.all([
    q,
    db.from("custody_totals").select("*"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0023 بالأول. ({error.message})</div>;
  const t = new Map((totals ?? []).map((x) => [x.custody_id, x]));
  const out = (rows ?? []).filter((r) => r.status === "open").reduce((s, r) => s + (r.currency === "IQD" ? Number(t.get(r.id)?.remaining ?? 0) : 0), 0);
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>العهد النقدية</h2>
        <Link className="btn ghost sm" href={showAll ? "/accounts/custody" : "/accounts/custody?all=1"}>{showAll ? "المفتوحة بس" : "حتى المسوّاة"}</Link>
      </div>
      <p className="meta" style={{ marginTop: -6 }}>
        فلوس تنطيها لعامل أو موظف يشتري بيها. يرجعلك بالوصولات فتسجلها مصاريف على العهدة، والباقي يرجع للصندوق.
      </p>
      <div className="kpis">
        <div className="kpi"><b className={out > 0 ? "tone-warn" : ""}>{money(out)}</b><span>فلوس بعهدة الناس هسه</span></div>
        <div className="kpi"><b>{(rows ?? []).filter((r) => r.status === "open").length}</b><span>عهد مفتوحة</span></div>
      </div>
      {!rows?.length ? (
        <div className="empty">ماكو عهد {showAll ? "" : "مفتوحة"}.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>رقم</th><th>التاريخ</th><th>بعهدة</th><th>الغرض</th><th className="n">المبلغ</th><th className="n">صرف بوصولات</th><th className="n">الباقي عنده</th><th>الحالة</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const x = t.get(r.id);
                return (
                  <tr key={r.id}>
                    <td className="num"><Link href={`/accounts/custody/${r.id}`}>#{r.no}</Link></td>
                    <td className="num">{r.day}</td>
                    <td><Link href={`/accounts/custody/${r.id}`}>{r.person}</Link></td>
                    <td style={{ whiteSpace: "normal" }}>{r.purpose}</td>
                    <td className="n num">{money(r.amount, r.currency)}</td>
                    <td className="n num">{money(x?.spent, r.currency)}</td>
                    <td className="n num">{r.status === "open" ? money(x?.remaining, r.currency) : "—"}</td>
                    <td>{r.status === "open" ? <span className="pill tone-warn">مفتوحة</span> : <span className="pill tone-ok">مسوّاة</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="sec">عهدة جديدة</h3>
      <form action={saveCustody} className="panel">
        <div className="fields">
          <Select name="worker_id" label="العامل" options={Object.fromEntries((workers ?? []).map((w) => [w.id, w.full_name]))} />
          <Input name="person" label="أو اسم شخص ثاني" />
          <Input name="amount" label="المبلغ" type="number" required />
          <Select name="currency" label="العملة" options={CURRENCIES} value="IQD" blank={false} />
          <AccountSelect />
          <Input name="day" label="التاريخ" type="date" value={today()} />
          <Input name="purpose" label="الغرض (شنو راح يشتري)" full />
        </div>
        <div className="actions"><button className="btn" type="submit">تسليم العهدة</button></div>
      </form>
    </>
  );
}
