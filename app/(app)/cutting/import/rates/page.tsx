import { Alert, type PageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { CUT_MACHINE, CUT_RATE_LABELS, mergeCutRates, type CutRates } from "@/lib/cut-cost";
import { GCODE_POSTS, KERF_COMP } from "@/lib/gcode";
import { supabase } from "@/lib/supabase/server";
import { saveCutRates } from "../actions";

export default async function CutRatesPage({ searchParams }: PageProps) {
  const { error, ok } = await searchParams;
  await requireRole(can.users);
  const db = await supabase();
  const { data } = await db.from("settings").select("cut_rates").eq("id", 1).maybeSingle();
  const r = mergeCutRates(data?.cut_rates);
  return (
    <>
      <Alert error={error} ok={ok} />
      <div className="bar"><h2>سرعات وأسعار القص</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>القيم الحالية افتراضية لماكنة بلازما 130 أمبير وليزر فايبر 3 كيلوواط. عدّلها من كتالوج مكائنكم أو من وقت قص فعلي (مثلاً قص 10 متر سمك 10 وحسب الدقائق).</p>
      <form action={saveCutRates} className="panel">
        <div className="fields">
          <label>الماكنة الأساسية
            <select name="machine" defaultValue={r.machine}>{Object.entries(CUT_MACHINE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          {(Object.keys(CUT_RATE_LABELS) as (keyof typeof CUT_RATE_LABELS)[]).map((k) => (
            <label key={k} className={k.endsWith("_speed") ? "full" : undefined}>
              {CUT_RATE_LABELS[k][0]} <small>{CUT_RATE_LABELS[k][1]}</small>
              <input name={k} defaultValue={String(r[k as keyof CutRates])} dir={k.endsWith("_speed") ? "ltr" : undefined} inputMode={k.endsWith("_speed") ? undefined : "decimal"} />
            </label>
          ))}
        </div>
        <h3 style={{ marginTop: 16 }}>ملف G-code للماكنة</h3>
        <p className="meta">اختار نوع كونترولر ماكنة القص حتى يطلع الملف بالأكواد اللي تفهمها. جرّب أول ملف على لوح سكراب أو بدون تشغيل الحرقة قبل الشغل الحقيقي.</p>
        <div className="fields">
          <label className="full">نوع الكونترولر
            <select name="gcode_post" defaultValue={r.gcode_post}>{Object.entries(GCODE_POSTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          </label>
          <label className="full">تعويض خط القص (kerf)
            <select name="kerf_comp" defaultValue={r.kerf_comp}>{Object.entries(KERF_COMP).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <small>إذا اخترت تعويض البرنامج، خلّي تعويض الماكنة صفر حتى ما ينحسب مرتين. عرض خط القص يتغير من إعدادات القص.</small>
          </label>
        </div>
        <div className="actions"><button className="btn" type="submit">حفظ</button></div>
      </form>
    </>
  );
}
