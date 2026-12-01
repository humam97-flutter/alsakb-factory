import { notFound } from "next/navigation";
import { Alert, Input, type IdPageProps } from "@/components/ui";
import { ROLE } from "@/lib/labels";
import { ROLE_INFO, type Role } from "@/lib/perms";
import { supabase } from "@/lib/supabase/server";
import { deleteJob, saveJob } from "../../actions";
import { PermGrid } from "../../perm-grid";

type Job = { id: string; name: string; base_role: Role; perms: string[]; own_tasks_only: boolean; notes: string | null };

export default async function JobPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const db = await supabase();
  let job: Job = { id: "", name: "", base_role: "operator", perms: ["tasks"], own_tasks_only: false, notes: null };
  let people: { id: string; full_name: string }[] = [];
  if (!isNew) {
    const [{ data, error }, { data: ps }] = await Promise.all([
      db.from("job_titles").select("id, name, base_role, perms, own_tasks_only, notes").eq("id", id).maybeSingle(),
      db.from("profiles").select("*").order("full_name"),
    ]);
    if (error) return <div className="alert">هاي الصفحة تحتاج ملف <b>0028_permissions.sql</b>. شغّله بـ Supabase أول.</div>;
    if (!data) notFound();
    job = data as Job;
    people = ((ps ?? []) as { id: string; full_name: string; job_id?: string | null }[]).filter((p) => p.job_id === id);
  }
  // اختيار المستوى من الرابط حتى تتحدث المربعات المتاحة قبل الحفظ
  const role = (sp.role && sp.role in ROLE ? sp.role : job.base_role) as Role;
  const self = isNew ? "/users/jobs/new" : `/users/jobs/${id}`;
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>{isNew ? "وظيفة جديدة" : job.name}</h2>{!isNew && <span className="meta">{people.length} موظف</span>}</div>

      <div className="panel" style={{ marginBottom: 12 }}>
        <div className="meta" style={{ marginBottom: 6 }}>مستوى الوصول للبيانات</div>
        <nav className="checks" aria-label="مستوى الوصول">
          {Object.entries(ROLE).map(([k, v]) => (
            <a key={k} href={`${self}?role=${k}`} className="btn ghost sm" aria-current={k === role ? "page" : undefined} style={k === role ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}>{v}</a>
          ))}
        </nav>
        <p className="meta" style={{ marginTop: 8 }}>{ROLE_INFO[role]}</p>
      </div>

      <form action={saveJob} className="panel">
        {!isNew && <input type="hidden" name="id" value={job.id} />}
        <input type="hidden" name="base_role" value={role} />
        <div className="fields">
          <Input name="name" label="اسم الوظيفة" value={job.name} required />
          <Input name="notes" label="وصف قصير" value={job.notes} />
          {role !== "manager" && (
            <label className="full" style={{ flexDirection: "row", alignItems: "center", gap: 8, color: "var(--ink)" }}>
              <input type="checkbox" name="own_tasks_only" value="yes" defaultChecked={job.own_tasks_only} />
              <span><b>مهامه فقط</b> <small>يشوف بس المراحل المسندة إله بأوامر العمل، وما تبين إله باقي بيانات المعمل</small></span>
            </label>
          )}
        </div>
        <h3 className="sec">الأقسام</h3>
        {role === "manager" ? <p className="meta">المدير يشوف كل الأقسام دائماً.</p> : <PermGrid role={role} checked={new Set(job.perms)} />}
        <div className="actions"><button className="btn" type="submit">{isNew ? "إضافة الوظيفة" : "حفظ"}</button></div>
      </form>

      {people.length > 0 && (
        <>
          <h3 className="sec">موظفين هاي الوظيفة</h3>
          <div className="checks">{people.map((p) => <a key={p.id} href={`/users/${p.id}`} className="pill tone-mut" style={{ textDecoration: "none" }}>{p.full_name}</a>)}</div>
        </>
      )}
      {!isNew && (
        <form action={deleteJob} style={{ marginTop: 18 }}>
          <input type="hidden" name="id" value={job.id} />
          <button className="btn ghost sm" type="submit" disabled={people.length > 0} title={people.length ? "انقل موظفيها أول" : undefined}>حذف الوظيفة</button>
        </form>
      )}
    </>
  );
}
