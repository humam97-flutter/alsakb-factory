import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { ROLE } from "@/lib/labels";
import { effectiveKeys, ALL_SECTIONS, type Role } from "@/lib/perms";
import { supabase } from "@/lib/supabase/server";

type Job = { id: string; name: string; base_role: Role; perms: string[]; own_tasks_only: boolean; notes: string | null };

export default async function JobsPage({ searchParams }: PageProps) {
  const { error, ok } = await searchParams;
  const db = await supabase();
  const [jobsRes, { data: profiles }] = await Promise.all([
    db.from("job_titles").select("id, name, base_role, perms, own_tasks_only, notes").order("position").order("name"),
    db.from("profiles").select("*"),
  ]);
  if (jobsRes.error) {
    return <div className="alert">هاي الصفحة تحتاج ملف <b>0028_permissions.sql</b>. شغّله بـ Supabase SQL Editor وبعدها تشتغل.</div>;
  }
  const jobs = (jobsRes.data ?? []) as Job[];
  const count = new Map<string, number>();
  for (const p of (profiles ?? []) as { job_id?: string | null }[]) if (p.job_id) count.set(p.job_id, (count.get(p.job_id) ?? 0) + 1);
  const label = new Map(ALL_SECTIONS.map((s) => [s.key, s.label]));
  return (
    <>
      <Alert error={error} ok={ok} />
      <div className="bar">
        <h2>الوظائف</h2>
        <Link className="btn" href="/users/jobs/new">+ وظيفة</Link>
      </div>
      <div className="cards" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
        {jobs.map((j) => {
          const keys = [...effectiveKeys(j.base_role, j.perms)];
          return (
            <Link key={j.id} href={`/users/jobs/${j.id}`} className="card">
              <div className="row between">
                <span className="t">{j.name}</span>
                <span className="meta">{count.get(j.id) ?? 0} موظف</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <span className="pill tone-info">{ROLE[j.base_role]}</span>
                {j.own_tasks_only && <span className="pill tone-warn">مهامه فقط</span>}
              </div>
              <div className="meta">{j.base_role === "manager" ? "كل الأقسام" : keys.map((k) => label.get(k)).join("، ") || "ولا قسم"}</div>
              {j.notes && <div className="meta">{j.notes}</div>}
            </Link>
          );
        })}
      </div>
      <p className="meta">
        <b>مستوى الوصول</b> هو اللي تفرضه قاعدة البيانات (مثلاً مدير الإنتاج ما يشوف الأسعار والأجور حتى لو فتح الرابط مباشرة).
        <b> الأقسام</b> تضيّق فوكه: شنو يطلع بالقائمة وشنو يقدر يفتح.
      </p>
    </>
  );
}
