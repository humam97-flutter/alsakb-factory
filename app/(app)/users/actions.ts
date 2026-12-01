"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, phoneToEmail, requireRole } from "@/lib/auth";
import { dbError, fail, list, str } from "@/lib/form";
import { ALL_KEYS, ALL_SECTIONS, type Role } from "@/lib/perms";
import { supabaseAdmin } from "@/lib/supabase/server";

const ROLES: Role[] = ["manager", "production", "storekeeper", "accountant", "operator"];
const NEED_0028 = "شغّل ملف 0028_permissions.sql بـ Supabase أول.";
const missing = (e: { message: string }) => /job_id|worker_id|perms_add|perms_remove|own_tasks_only|job_titles/.test(e.message);

type Admin = ReturnType<typeof supabaseAdmin>;
async function jobOf(admin: Admin, id: string | null) {
  if (!id) return null;
  const { data } = await admin.from("job_titles").select("id, base_role, perms").eq("id", id).maybeSingle();
  return data as { id: string; base_role: Role; perms: string[] } | null;
}

export async function createUser(form: FormData) {
  await requireRole(can.users);
  const full_name = str(form, "full_name");
  const phone = str(form, "phone");
  const password = str(form, "password");
  const job_id = str(form, "job_id");
  const worker_id = str(form, "worker_id");
  if (!full_name || !phone) fail("/users", "املأ الاسم والهاتف.");
  if (!password || password.length < 6) fail("/users", "كلمة السر لازم تكون 6 أحرف أو أكثر.");
  const admin = supabaseAdmin();
  const job = await jobOf(admin, job_id);
  const role = job?.base_role ?? (str(form, "role") as Role | null) ?? "operator";
  if (!ROLES.includes(role)) fail("/users", "اختار الوظيفة.");
  const { data, error } = await admin.auth.admin.createUser({ email: phoneToEmail(phone), password, email_confirm: true });
  if (error) fail("/users", error.message.includes("already") ? "هذا الرقم مسجل من قبل." : "تعذر إنشاء الحساب: " + error.message);
  const row: Record<string, unknown> = { id: data.user.id, full_name, phone, role };
  if (job) row.job_id = job.id;
  if (worker_id) row.worker_id = worker_id;
  const { error: pe } = await admin.from("profiles").insert(row);
  if (pe) {
    await admin.auth.admin.deleteUser(data.user.id);
    fail("/users", missing(pe) ? NEED_0028 : pe.code === "23505" && pe.message.includes("worker") ? "سجل العامل هذا مربوط بحساب ثاني." : dbError(pe));
  }
  revalidatePath("/users");
  redirect("/users?ok=" + encodeURIComponent(`أُنشئ حساب ${full_name}. أعطه رقم هاتفه وكلمة السر.`));
}

export async function updateUser(form: FormData) {
  const me = await requireRole(can.users);
  const id = str(form, "id")!;
  const back = `/users/${id}`;
  const active = form.get("active") === "yes";
  const admin = supabaseAdmin();
  const job = await jobOf(admin, str(form, "job_id"));
  const role: Role = job?.base_role ?? ((str(form, "role") as Role | null) ?? "operator");
  if (!ROLES.includes(role)) fail(back, "اختار مستوى الوصول.");
  if (id === me.id && (role !== "manager" || !active)) fail(back, "لا يمكنك إزالة صلاحية المدير عن حسابك.");

  // نخزن الفرق عن الوظيفة بس، حتى لما تتعدل الوظيفة يتحدث الكل
  const checked = new Set(list(form, "perms"));
  const allowed = ALL_SECTIONS.filter((s) => s.role(role)).map((s) => s.key);
  const base = new Set(job ? job.perms : ALL_KEYS);
  const perms_add = role === "manager" ? [] : allowed.filter((k) => checked.has(k) && !base.has(k));
  const perms_remove = role === "manager" ? [] : allowed.filter((k) => !checked.has(k) && base.has(k));
  const own = str(form, "own_tasks_only");
  // تغيّرت الوظيفة أو المستوى: المربعات كانت للوظيفة القديمة، فنبدي من الجديدة
  if ((str(form, "prev_job") ?? "") !== (job?.id ?? "") || str(form, "prev_role") !== role) {
    perms_add.length = 0;
    perms_remove.length = 0;
  }

  const { error } = await admin
    .from("profiles")
    .update({
      full_name: str(form, "full_name") ?? undefined,
      role,
      active,
      job_id: job?.id ?? null,
      worker_id: str(form, "worker_id"),
      perms_add,
      perms_remove,
      own_tasks_only: own === "yes" ? true : own === "no" ? false : null,
    })
    .eq("id", id);
  if (error) fail(back, missing(error) ? NEED_0028 : error.code === "23505" ? "سجل العامل هذا مربوط بحساب ثاني." : dbError(error));
  const password = str(form, "password");
  if (password) {
    if (password.length < 6) fail(back, "كلمة السر لازم تكون 6 أحرف أو أكثر.");
    const { error: e } = await admin.auth.admin.updateUserById(id, { password });
    if (e) fail(back, "تعذر تغيير كلمة السر: " + e.message);
  }
  revalidatePath("/users");
  redirect(back + "?ok=" + encodeURIComponent("تم الحفظ."));
}

// إرجاع الموظف لصلاحيات وظيفته بالضبط
export async function resetUserPerms(form: FormData) {
  await requireRole(can.users);
  const id = str(form, "id")!;
  const { error } = await supabaseAdmin().from("profiles").update({ perms_add: [], perms_remove: [], own_tasks_only: null }).eq("id", id);
  if (error) fail(`/users/${id}`, missing(error) ? NEED_0028 : dbError(error));
  revalidatePath("/users");
  redirect(`/users/${id}?ok=` + encodeURIComponent("رجعت صلاحياته مثل وظيفته."));
}

export async function saveJob(form: FormData) {
  const me = await requireRole(can.users);
  const id = str(form, "id");
  const back = id ? `/users/jobs/${id}` : "/users/jobs/new";
  const name = str(form, "name");
  const base_role = str(form, "base_role") as Role | null;
  if (!name || !base_role || !ROLES.includes(base_role)) fail(back, "املأ اسم الوظيفة ومستوى الوصول.");
  const admin = supabaseAdmin();
  if (id && base_role !== "manager") {
    const { data: mine } = await admin.from("profiles").select("job_id").eq("id", me.id).maybeSingle();
    if (mine?.job_id === id) fail(back, "هاي وظيفتك. ما تكدر تنزّل مستواها عن المدير.");
  }
  const allowed = new Set(ALL_SECTIONS.filter((s) => s.role(base_role)).map((s) => s.key));
  const row = {
    name,
    base_role,
    perms: base_role === "manager" ? [] : list(form, "perms").filter((k) => allowed.has(k)),
    own_tasks_only: base_role !== "manager" && form.get("own_tasks_only") === "yes",
    notes: str(form, "notes"),
  };
  const { data, error } = id
    ? await admin.from("job_titles").update(row).eq("id", id).select("id").single()
    : await admin.from("job_titles").insert({ ...row, position: 100 }).select("id").single();
  if (error) fail(back, missing(error) ? NEED_0028 : dbError(error));
  revalidatePath("/users", "layout");
  redirect(`/users/jobs/${data.id}?ok=` + encodeURIComponent("حُفظت الوظيفة. أي تغيير يطبّق على كل موظفيها."));
}

export async function deleteJob(form: FormData) {
  const me = await requireRole(can.users);
  const id = str(form, "id")!;
  const admin = supabaseAdmin();
  const { data: mine } = await admin.from("profiles").select("job_id").eq("id", me.id).maybeSingle();
  if (mine?.job_id === id) fail(`/users/jobs/${id}`, "هاي وظيفتك، ما تنحذف.");
  const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("job_id", id);
  if (count) fail(`/users/jobs/${id}`, `عليها ${count} موظف. انقلهم لوظيفة ثانية أول.`);
  const { error } = await admin.from("job_titles").delete().eq("id", id);
  if (error) fail(`/users/jobs/${id}`, dbError(error));
  revalidatePath("/users", "layout");
  redirect("/users/jobs?ok=" + encodeURIComponent("انحذفت الوظيفة."));
}
