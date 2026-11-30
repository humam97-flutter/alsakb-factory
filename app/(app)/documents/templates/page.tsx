import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase/server";
import { TEMPLATE_CATS } from "./template-form";

// مقتطف من النص بدون التحية والأسطر الفارغة
const snip = (b: string) => {
  const t = b.split("\n").map((x) => x.trim()).filter((x) => x && !/^تحية طيبة/.test(x)).join(" ");
  return t.length > 140 ? t.slice(0, 140) + "…" : t;
};

export default async function TemplatesPage({ searchParams }: PageProps) {
  await requireRole(can.docs);
  const sp = await searchParams;
  const db = await supabase();
  const { data: rows, error } = await db.from("letter_templates").select("id, key, category, name, subject, body, active").order("sort").order("name");
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0024 بالأول. ({error.message})</div>;
  const shown = (rows ?? []).filter((r) => sp.all === "1" || r.active);
  const cats = [...new Set([...TEMPLATE_CATS, ...shown.map((r) => r.category)])].filter((c) => shown.some((r) => r.category === c));
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>نماذج الكتب</h2>
        <Link className="btn" href="/documents/templates/new">+ نموذج جديد</Link>
        <Link className="btn ghost sm" href={sp.all === "1" ? "/documents/templates" : "/documents/templates?all=1"}>{sp.all === "1" ? "الظاهرة بس" : "حتى المخفية"}</Link>
        <Link className="btn ghost sm" href="/documents">المستندات</Link>
      </div>
      <p className="meta" style={{ marginTop: -6 }}>
        اختار نموذج، يفتح كتاب صادر جديد بنصه جاهز. تعدل الفراغات والنص، وتحفظه برقم صادر، وتطبعه على ورقة المعمل.
      </p>
      {cats.map((c) => (
        <section key={c}>
          <h3 className="sec">{c}</h3>
          <div className="kinds-grid">
            {shown.filter((r) => r.category === c).map((r) => (
              <div key={r.id} className="panel kind-card">
                <div className="row between">
                  <b>{r.name}</b>
                  {!r.active && <span className="pill tone-mut">مخفي</span>}
                </div>
                <p className="meta tpl-snip">{snip(r.body)}</p>
                <div className="row" style={{ gap: 6 }}>
                  <Link className="btn sm" href={`/documents/new?template=${r.id}`}>استخدام</Link>
                  <Link className="btn ghost sm" href={`/documents/templates/${r.id}`}>تعديل النموذج</Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
