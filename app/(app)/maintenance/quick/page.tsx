import Link from "next/link";
import { Upload } from "@/components/upload";
import { Alert, type PageProps } from "@/components/ui";
import { MACHINE_STATUS } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { quickReport, setMaintPhoto } from "../actions";

// بلاغ عطل سريع من الموبايل: اختار الماكنة، اكتب كلمتين، صوّر، وخلصت
export default async function QuickReportPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  if (sp.sent) {
    const { data: r } = await db.from("maintenance").select("id, no, photo_path, machine:machines(code, name)").eq("id", sp.sent).maybeSingle();
    if (r) {
      const m = r.machine as unknown as { code: string; name: string };
      return (
        <div className="quick">
          <div className="panel" style={{ textAlign: "center" }}>
            <div style={{ fontSize: 40 }}>✓</div>
            <h2 style={{ margin: "4px 0" }}>انسجل البلاغ #{r.no}</h2>
            <p className="meta">{m.code}. {m.name} · المسؤول وصله تنبيه</p>
            <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
              {r.photo_path ? (
                <span className="pill tone-ok">انضافت الصورة</span>
              ) : (
                <Upload bucket="maintenance" folder={r.id} save={setMaintPhoto.bind(null, r.id)} label="📷 ضيف صورة للعطل" accept="image/*" />
              )}
            </div>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <Link className="btn" href="/maintenance/quick">بلاغ ثاني</Link>
            <Link className="btn ghost" href={`/maintenance/${r.id}`}>تفاصيل البلاغ</Link>
          </div>
        </div>
      );
    }
  }
  const { data: machines } = await db.from("machines").select("id, code, name, status").order("code");
  const list = [...(machines ?? [])].sort((a, b) => Number(a.code) - Number(b.code));
  return (
    <div className="quick">
      <Alert error={sp.error} ok={sp.ok} />
      <h2>بلاغ عطل</h2>
      <form action={quickReport} className="panel">
        <div className="meta" style={{ marginBottom: 6 }}>1. أي ماكنة؟</div>
        <div className="qmachines">
          {list.map((m) => (
            <label key={m.id}>
              <input type="radio" name="machine_id" value={m.id} defaultChecked={sp.machine === m.id} required />
              <span><b className="num">{m.code}</b> {m.name}{m.status !== "running" && <small className={`tone-${MACHINE_STATUS[m.status]?.tone}`}> · {MACHINE_STATUS[m.status]?.label}</small>}</span>
            </label>
          ))}
        </div>
        <div className="meta" style={{ margin: "14px 0 6px" }}>2. شنو صار؟</div>
        <textarea name="description" required rows={3} placeholder="مثلاً: صوت عالي بالمحرك، تسريب زيت، ما تشتغل..." style={{ width: "100%", fontSize: 16 }} />
        <div className="meta" style={{ margin: "14px 0 6px" }}>3. الماكنة واكفة؟</div>
        <div className="qyes">
          <label><input type="radio" name="stopped" value="yes" /><span className="tone-bad">إي، واكفة</span></label>
          <label><input type="radio" name="stopped" value="no" defaultChecked /><span>لا، تشتغل بس بيها مشكلة</span></label>
        </div>
        <button className="btn" type="submit" style={{ width: "100%", marginTop: 16, padding: "12px", fontSize: 16 }}>إرسال البلاغ</button>
        <p className="meta" style={{ marginBottom: 0 }}>بعد الإرسال تكدر تصوّر العطل.</p>
      </form>
    </div>
  );
}
