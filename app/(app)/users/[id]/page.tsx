import { notFound } from "next/navigation";
import { Alert, Input, Select, type IdPageProps } from "@/components/ui";
import { ROLE } from "@/lib/labels";
import { ALL_KEYS, effectiveKeys, ROLE_INFO, type Role } from "@/lib/perms";
import { supabase } from "@/lib/supabase/server";
import { resetUserPerms, updateUser } from "../actions";
import { PermGrid } from "../perm-grid";

type Job = { id: string; name: string; base_role: Role; perms: string[]; own_tasks_only: boolean };

export default async function UserPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  const db = await supabase();
  const [{ data: u }, jobsRes, { data: workers }, { data: profiles }] = await Promise.all([
    db.from("profiles").select("*").eq("id", id).maybeSingle(),
    db.from("job_titles").select("id, name, base_role, perms, own_tasks_only").order("position").order("name"),
    db.from("workers").select("id, full_name, job").eq("active", true).order("full_name"),
    db.from("profiles").select("id, worker_id"),
  ]);
  if (!u) notFound();
  const ready = !jobsRes.error;
  const jobs = (jobsRes.data ?? []) as Job[];
  const job = jobs.find((j) => j.id === u.job_id) ?? null;
  const role = u.role as Role;
  const base = new Set(job ? job.perms : ALL_KEYS);
  const keys = effectiveKeys(role, job ? job.perms : null, u.perms_add ?? [], u.perms_remove ?? []);
  const taken = new Set((profiles ?? []).filter((p) => p.id !== id && p.worker_id).map((p) => p.worker_id));
  const custom = (u.perms_add?.length ?? 0) + (u.perms_remove?.length ?? 0) > 0 || (u.own_tasks_only ?? null) !== null;
  const jobOwn = job?.own_tasks_only ?? false;

  return (
    <>
      <Alert error={error} ok={ok} />
      {!ready && <div className="alert">هاي الصفحة تحتاج ملف <b>0028_permissions.sql</b>. شغّله بـ Supabase أول.</div>}
      <div className="bar"><h2>{u.full_name}</h2><span className="meta num">{u.phone}</span></div>
      <form action={updateUser} className="panel">
        <input type="hidden" name="id" value={u.id} />
        <input type="hidden" name="prev_job" value={u.job_id ?? ""} />
        <input type="hidden" name="prev_role" value={role} />
        <div className="fields">
          <Input name="full_name" label="الاسم" value={u.full_name} required />
          {jobs.length ? (
            <Select name="job_id" label="الوظيفة" options={Object.fromEntries(jobs.map((j) => [j.id, j.name]))} value={u.job_id} />
          ) : null}
          {!job && (
            <label>
              مستوى الوصول (إذا بدون وظيفة)
              <select name="role" defaultValue={role}>
                {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          )}
          <Select
            name="worker_id"
            label="سجل العامل المربوط"
            options={Object.fromEntries((workers ?? []).filter((w) => !taken.has(w.id)).map((w) => [w.id, w.full_name + (w.job ? ` · ${w.job}` : "")]))}
            value={u.worker_id}
          />
          <label>
            شنو يشوف من أوامر العمل
            <select name="own_tasks_only" defaultValue={u.own_tasks_only == null ? "" : u.own_tasks_only ? "yes" : "no"}>
              <option value="">حسب الوظيفة ({jobOwn ? "مهامه فقط" : "كل الأوامر"})</option>
              <option value="yes">مهامه فقط</option>
              <option value="no">كل الأوامر</option>
            </select>
          </label>
          <Select name="active" label="الحالة" options={{ yes: "فعّال", no: "موقوف" }} value={u.active ? "yes" : "no"} blank={false} />
          <Input name="password" label="كلمة سر جديدة (اتركه فارغاً)" />
        </div>

        <h3 className="sec">الأقسام اللي يشوفها</h3>
        <p className="meta" style={{ marginTop: -4 }}>
          مستوى الوصول: <b>{ROLE[role]}</b> · {ROLE_INFO[role]}.
          {job ? ` المربعات تبدي من وظيفة «${job.name}»، وأي تغيير هنا يخص ${u.full_name} بس.` : " بدون وظيفة: ياخذ كل أقسام مستواه إلا اللي تشيلها."}
        </p>
        <PermGrid role={role} checked={keys} base={job ? base : undefined} />
        {role !== "manager" && (u.own_tasks_only ?? jobOwn) && (
          <p className="meta">«مهامه فقط» مفعّل: حتى لو مأشر أقسام ثانية، ما يشوف غير مهامه وشاشة الورشة والحاسبات. وقاعدة البيانات نفسها ما ترجعله غير المراحل المسندة إله.</p>
        )}
        <div className="actions"><button className="btn" type="submit">حفظ</button></div>
      </form>
      {custom && job && (
        <form action={resetUserPerms} style={{ marginTop: 10 }}>
          <input type="hidden" name="id" value={u.id} />
          <button className="btn ghost sm" type="submit">رجّع صلاحياته مثل وظيفته</button>
        </form>
      )}
      <p className="meta">إذا غيّرت الوظيفة، تنعاد المربعات حسب الوظيفة الجديدة، وبعدها تكدر تعدّلها.</p>
    </>
  );
}
