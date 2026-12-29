import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { PRODUCT_TYPE } from "@/lib/planning";
import { supabase } from "@/lib/supabase/server";
import { saveRouting } from "../wo-actions";

// مسارات التصنيع الجاهزة (Routings): مراحل ثابتة لكل نوع منتج تنطبق على الأمر بضغطة
export default async function RoutingsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const { data: rs, error } = await db.from("routings").select("id, name, product_type, notes, active, steps:routing_steps(id, plan_hours)").order("position").order("name");
  return (
    <>
      <Alert error={sp.error ?? (error ? "شغّل ملف 0033 أولاً حتى تشتغل المسارات." : undefined)} ok={sp.ok} />
      <div className="bar"><h2>مسارات التصنيع</h2></div>
      <p className="meta">كل مسار هو تسلسل مراحل بمراكز عملها وساعاتها وتعليماتها وقائمة فحصها. من صفحة الأمر تختار المسار وتنطبق المراحل كلها، أو تحفظ مراحل أمر ناجح كمسار جديد.</p>
      {(rs ?? []).length ? (
        <div className="grid">
          {(rs ?? []).map((r) => {
            const st = (r.steps ?? []) as { id: string; plan_hours: number | null }[];
            return (
              <Link key={r.id} href={`/production/routings/${r.id}`} className={`card s-${r.active ? "info" : "mut"}`}>
                <span className="t">{r.name}</span>
                <div className="meta">
                  {r.product_type && <span>{PRODUCT_TYPE[r.product_type] ?? r.product_type}</span>}
                  <span><span className="num">{st.length}</span> مرحلة</span>
                  {!r.active && <span>موقوف</span>}
                </div>
                {r.notes && <div className="meta">{r.notes}</div>}
              </Link>
            );
          })}
        </div>
      ) : <div className="empty">ما اكو مسارات بعد.</div>}
      {can.production(me.role) && (
        <form action={saveRouting} className="panel row" style={{ marginTop: 12, gap: 6 }}>
          <input name="name" placeholder="اسم المسار، مثلاً: خزان أفقي 10 م³" aria-label="اسم المسار" required style={{ flex: "2 1 220px", width: "auto" }} />
          <select name="product_type" aria-label="نوع المنتج" style={{ width: 130 }}>
            <option value="">نوع المنتج</option>
            {Object.entries(PRODUCT_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="btn" type="submit">+ مسار جديد</button>
        </form>
      )}
    </>
  );
}
