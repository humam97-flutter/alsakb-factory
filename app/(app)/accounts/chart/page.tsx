import Link from "next/link";
import { Alert, Input, Select, type PageProps } from "@/components/ui";
import { KIND, type GlAccount } from "@/lib/gl";
import { supabase } from "@/lib/supabase/server";
import { saveGlAccount, toggleGlAccount } from "../gl-actions";

// دليل الحسابات: الحسابات الأساسية ثابتة (تستخدمها القيود التلقائية)، وتگدر تضيف حسابات فرعية للقيود اليدوية
export default async function ChartPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const { data, error } = await db.from("gl_accounts").select("*").order("code");
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0026 بالأول. ({error.message})</div>;
  const accs = (data ?? []) as (GlAccount & { notes: string | null })[];
  const depth = (code: string) => Math.max(0, code.length - 1);

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>دليل الحسابات</h2>
        <Link className="btn ghost sm" href="/accounts/ledger">ميزان المراجعة</Link>
        <Link className="btn ghost sm" href="/accounts/journal/new">+ قيد يدوي</Link>
      </div>
      <p className="meta" style={{ marginTop: -6 }}>
        على طريقة النظام المحاسبي الموحد: 1 الموجودات، 2 المطلوبات وحقوق الملكية، 3 المصروفات، 4 الإيرادات.
      </p>
      <div className="tbl">
        <table>
          <thead><tr><th>الرمز</th><th>الحساب</th><th>النوع</th><th></th></tr></thead>
          <tbody>
            {accs.map((a) => (
              <tr key={a.code} style={{ opacity: a.active ? 1 : 0.5 }}>
                <td className="num">{a.code}</td>
                <td style={{ paddingInlineStart: 12 + depth(a.code) * 14 }}>
                  {a.parent ? <Link href={`/accounts/ledger/${a.code}`}>{a.name}</Link> : <b>{a.name}</b>}
                  {a.monetary && <span className="meta"> · يتعدل بفرق الصرف</span>}
                </td>
                <td><span className="meta">{KIND[a.kind]}</span></td>
                <td>
                  {a.system ? <span className="meta">أساسي</span> : (
                    <form action={toggleGlAccount}>
                      <input type="hidden" name="code" value={a.code} />
                      <input type="hidden" name="active" value={a.active ? "0" : "1"} />
                      <button className="btn ghost sm" type="submit">{a.active ? "إيقاف" : "تفعيل"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="sec">حساب فرعي جديد</h3>
      <form action={saveGlAccount} className="panel">
        <div className="fields">
          <Select name="parent" label="تحت حساب" options={Object.fromEntries(accs.filter((a) => a.active).map((a) => [a.code, `${a.code} · ${a.name}`]))} />
          <Input name="code" label="الرمز (يبدي برمز الحساب الرئيسي، مثلاً 3401)" required />
          <Input name="name" label="الاسم" required />
          <label className="row" style={{ gap: 6, alignSelf: "end" }}><input type="checkbox" name="monetary" /> رصيد نقدي (يتعدل بفرق الصرف)</label>
          <Input name="notes" label="ملاحظات" full />
        </div>
        <div className="actions"><button className="btn" type="submit">إضافة</button></div>
      </form>
      <p className="meta">الحسابات الفرعية تنفع للقيود اليدوية، مثلاً تقسيم المصاريف العامة (34) لإيجار وكهرباء. القيود التلقائية تبقى على الحساب الأساسي.</p>
    </>
  );
}
