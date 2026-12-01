import Link from "next/link";
import { Alert, Input, Select, type PageProps } from "@/components/ui";
import { ROLE } from "@/lib/labels";
import { effectiveKeys, type Role } from "@/lib/perms";
import { supabase } from "@/lib/supabase/server";
import { createUser } from "./actions";

type Job = { id: string; name: string; base_role: Role; perms: string[]; own_tasks_only: boolean };
type Profile = {
  id: string; full_name: string; phone: string; role: Role; active: boolean;
  job_id?: string | null; worker_id?: string | null; perms_add?: string[]; perms_remove?: string[]; own_tasks_only?: boolean | null;
};

export default async function UsersPage({ searchParams }: PageProps) {
  const { error, ok } = await searchParams;
  const db = await supabase();
  const [{ data: users }, jobsRes, { data: workers }] = await Promise.all([
    db.from("profiles").select("*").order("full_name"),
    db.from("job_titles").select("id, name, base_role, perms, own_tasks_only").order("position").order("name"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
  ]);
  const ready = !jobsRes.error;
  const jobs = (jobsRes.data ?? []) as Job[];
  const jmap = new Map(jobs.map((j) => [j.id, j]));
  const wmap = new Map((workers ?? []).map((w) => [w.id, w.full_name]));
  const list = (users ?? []) as Profile[];
  const linked = new Set(list.map((u) => u.worker_id).filter(Boolean));

  return (
    <>
      <Alert error={error} ok={ok} />
      {!ready && <div className="alert">صفحة الوظائف والصلاحيات تحتاج ملف <b>0028_permissions.sql</b>. شغّله بـ Supabase SQL Editor وبعدها تشتغل.</div>}
      <div className="bar"><h2>الموظفون</h2><span className="meta">{list.length} حساب</span></div>
      <div className="tbl">
        <table>
          <thead><tr><th>الاسم</th><th>الهاتف</th><th>الوظيفة</th><th>سجل العامل</th><th>يشوف</th><th>الحالة</th></tr></thead>
          <tbody>
            {list.map((u) => {
              const job = u.job_id ? jmap.get(u.job_id) : null;
              const own = u.role !== "manager" && (u.own_tasks_only ?? job?.own_tasks_only ?? false);
              const keys = effectiveKeys(u.role, job ? job.perms : null, u.perms_add ?? [], u.perms_remove ?? []);
              const custom = (u.perms_add?.length ?? 0) + (u.perms_remove?.length ?? 0) > 0 || u.own_tasks_only != null;
              return (
                <tr key={u.id}>
                  <td><Link href={`/users/${u.id}`}>{u.full_name}</Link></td>
                  <td className="num">{u.phone}</td>
                  <td>{job ? job.name : <span className="meta">{ROLE[u.role]} (بدون وظيفة)</span>}</td>
                  <td>{u.worker_id ? wmap.get(u.worker_id) ?? "—" : <span className="meta">—</span>}</td>
                  <td>
                    {u.role === "manager" ? <span className="pill tone-info">كل شي</span>
                      : own ? <span className="pill tone-warn">مهامه فقط</span>
                      : <span className="meta">{keys.size} قسم{custom ? " · معدّلة له" : ""}</span>}
                  </td>
                  <td>{u.active ? <span className="pill tone-ok">فعّال</span> : <span className="pill tone-mut">موقوف</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="sec">إضافة موظف</h3>
      <form action={createUser} className="panel">
        <div className="fields">
          <Input name="full_name" label="الاسم" required />
          <Input name="phone" label="رقم الهاتف (اسم الدخول)" type="tel" required />
          {ready && jobs.length ? (
            <Select name="job_id" label="الوظيفة" options={Object.fromEntries(jobs.map((j) => [j.id, j.name + (j.own_tasks_only ? " (مهامه فقط)" : "")]))} blank={false} value={jobs[jobs.length - 1]?.id} />
          ) : (
            <Select name="role" label="الدور" options={ROLE} value="operator" blank={false} />
          )}
          {ready && (
            <Select name="worker_id" label="سجل العامل (حتى تطلع إله مهامه)" options={Object.fromEntries((workers ?? []).filter((w) => !linked.has(w.id)).map((w) => [w.id, w.full_name]))} />
          )}
          <Input name="password" label="كلمة السر (6 أحرف أو أكثر)" required />
        </div>
        <div className="actions"><button className="btn" type="submit">إنشاء الحساب</button></div>
      </form>
      <p className="meta">
        الوظيفة تحدد شنو يشوف الموظف. تقدر تعدّل الوظائف من تبويب «الوظائف»، وتضيف أو تشيل أقسام لموظف بالذات من صفحته.
        اللي وظيفته «مهامه فقط» يشوف بس المراحل المسندة إله بأوامر العمل، فلازم تربط حسابه بسجل العامل.
      </p>
    </>
  );
}
