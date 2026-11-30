import { AccountSelect } from "@/components/account-select";
import { Alert, Input, Select, type PageProps } from "@/components/ui";
import { CURRENCIES, money, PAY_METHOD, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deletePartnerMove, savePartner, savePartnerMove } from "../plus-actions";

export default async function PartnersPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: partners, error }, { data: moves }] = await Promise.all([
    db.from("partners").select("*").order("name"),
    db.from("partner_moves").select("*").order("day", { ascending: false }).limit(300),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0023 بالأول. ({error.message})</div>;
  const name = new Map((partners ?? []).map((p) => [p.id, p.name]));
  const tot = (pid: string, kind: string, cur: string) =>
    (moves ?? []).filter((m) => m.partner_id === pid && m.kind === kind && m.currency === cur).reduce((s, m) => s + Number(m.amount), 0);
  const all = (kind: string, cur: string) => (moves ?? []).filter((m) => m.kind === kind && m.currency === cur).reduce((s, m) => s + Number(m.amount), 0);
  const hasUsd = (moves ?? []).some((m) => m.currency === "USD");

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>الشركاء ورأس المال</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>
        الفلوس اللي يحطها الشريك بالمعمل (رأس مال) واللي يسحبها لنفسه (سحوبات). تدخل وتطلع من الصندوق بس ما تنحسب إيراد ولا مصروف، فما تخرب الربح.
      </p>
      <div className="kpis">
        <div className="kpi"><b>{money(all("capital", "IQD"))}</b><span>رأس المال المدفوع{hasUsd ? ` + ${money(all("capital", "USD"), "USD")}` : ""}</span></div>
        <div className="kpi"><b>{money(all("drawing", "IQD"))}</b><span>السحوبات{hasUsd ? ` + ${money(all("drawing", "USD"), "USD")}` : ""}</span></div>
        <div className="kpi"><b>{money(all("capital", "IQD") - all("drawing", "IQD"))}</b><span>الصافي</span></div>
      </div>

      {(partners ?? []).length > 0 && (
        <div className="tbl">
          <table>
            <thead><tr><th>الشريك</th><th className="n">النسبة</th><th className="n">رأس المال</th><th className="n">السحوبات</th><th className="n">الصافي</th></tr></thead>
            <tbody>
              {partners!.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="n num">{p.share_pct !== null ? `${Number(p.share_pct)}%` : "—"}</td>
                  <td className="n num">{money(tot(p.id, "capital", "IQD"))}</td>
                  <td className="n num">{money(tot(p.id, "drawing", "IQD"))}</td>
                  <td className="n num">{money(tot(p.id, "capital", "IQD") - tot(p.id, "drawing", "IQD"))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(partners ?? []).length > 0 && (
        <>
          <h3 className="sec">تسجيل رأس مال أو سحب</h3>
          <form action={savePartnerMove} className="panel">
            <div className="fields">
              <Select name="partner_id" label="الشريك" options={Object.fromEntries(partners!.map((p) => [p.id, p.name]))} value={partners!.length === 1 ? partners![0].id : null} />
              <Select name="kind" label="الحركة" options={{ capital: "رأس مال (دخل للمعمل)", drawing: "سحب (طلع للشريك)" }} value="drawing" blank={false} />
              <Input name="amount" label="المبلغ" type="number" required />
              <Select name="currency" label="العملة" options={CURRENCIES} value="IQD" blank={false} />
              <Select name="method" label="الطريقة" options={PAY_METHOD} value="cash" blank={false} />
              <AccountSelect />
              <Input name="day" label="التاريخ" type="date" value={today()} />
              <Input name="note" label="ملاحظة" full />
            </div>
            <div className="actions"><button className="btn" type="submit">تسجيل</button></div>
          </form>
        </>
      )}

      {(moves ?? []).length > 0 && (
        <>
          <h3 className="sec">الحركات</h3>
          <div className="tbl">
            <table>
              <thead><tr><th>التاريخ</th><th>الشريك</th><th>الحركة</th><th>ملاحظة</th><th className="n">المبلغ</th><th></th></tr></thead>
              <tbody>
                {moves!.map((m) => (
                  <tr key={m.id}>
                    <td className="num">{m.day}</td>
                    <td>{name.get(m.partner_id)}</td>
                    <td>{m.kind === "capital" ? <span className="pill tone-ok">رأس مال</span> : <span className="pill tone-warn">سحب</span>}</td>
                    <td style={{ whiteSpace: "normal" }}>{m.note}</td>
                    <td className="n num">{money(m.amount, m.currency)}</td>
                    <td>
                      <form action={deletePartnerMove}>
                        <input type="hidden" name="id" value={m.id} />
                        <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="sec">شريك جديد</h3>
      <form action={savePartner} className="panel">
        <div className="fields">
          <Input name="name" label="الاسم" required />
          <Input name="share_pct" label="نسبته من الأرباح %" type="number" />
          <Input name="phone" label="الهاتف" type="tel" />
          <Input name="notes" label="ملاحظات" />
        </div>
        <div className="actions"><button className="btn" type="submit">إضافة</button></div>
      </form>
    </>
  );
}
