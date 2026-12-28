"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { dbError, fail, list, numOrNull, str } from "@/lib/form";
import { addDays, today } from "@/lib/labels";
import { MAINT_PRIORITY } from "@/lib/maintenance";
import { supabase } from "@/lib/supabase/server";
import { sendTelegram } from "@/lib/telegram";

type Db = Awaited<ReturnType<typeof supabase>>;

const ok = (path: string, msg: string): never => redirect(path + (path.includes("?") ? "&" : "?") + "ok=" + encodeURIComponent(msg));

// حالة الماكنة تمشي ويا الصيانة: عطل مفتوح = عاطلة، صيانة شغالة = صيانة، الإنجاز يرجعها تعمل
async function syncMachine(db: Db, machine_id: string) {
  const { data: open } = await db.from("maintenance").select("kind, priority").eq("machine_id", machine_id).neq("stage", "done");
  const list = open ?? [];
  if (list.some((r) => r.kind === "breakdown" && r.priority !== "low")) {
    await db.from("machines").update({ status: "broken" }).eq("id", machine_id);
  } else if (list.length) {
    await db.from("machines").update({ status: "maintenance" }).eq("id", machine_id).in("status", ["running", "broken"]);
  } else {
    await db.from("machines").update({ status: "running" }).eq("id", machine_id).in("status", ["broken", "maintenance"]);
  }
}

async function meterOf(db: Db, machine_id: string) {
  const { data: u } = await db.from("machine_usage").select("hours_total").eq("machine_id", machine_id).maybeSingle();
  return u ? Number(u.hours_total) : null;
}

function refresh(machine_id?: string | null) {
  revalidatePath("/maintenance", "layout");
  revalidatePath("/machines");
  if (machine_id) revalidatePath(`/machines/${machine_id}`, "layout");
}

// تنبيه تيليكرام للمسؤول عن البلاغ الجديد (إذا مربوط)
async function notify(db: Db, text: string) {
  const { data: st } = await db.from("settings").select("telegram_chat_id").eq("id", 1).maybeSingle();
  if (st?.telegram_chat_id) await sendTelegram(st.telegram_chat_id, text).catch(() => null);
}

// ---------- أمر عمل الصيانة ----------
export async function saveMaintenance(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/maintenance/${id}` : "/maintenance/new";
  const machine_id = str(form, "machine_id");
  if (!machine_id) fail(back, "اختر الماكنة.");
  const row: Record<string, unknown> = {
    machine_id,
    kind: str(form, "kind") ?? "breakdown",
    stage: str(form, "stage") ?? "reported",
    priority: str(form, "priority") ?? "normal",
    day: str(form, "day") ?? undefined,
    reported_by: str(form, "reported_by"),
    technician_id: str(form, "technician_id"),
    done_by: str(form, "done_by"),
    labor_hours: numOrNull(form, "labor_hours"),
    vendor_id: str(form, "vendor_id"),
    vendor_cost: numOrNull(form, "vendor_cost"),
    vendor_invoice: str(form, "vendor_invoice"),
    cost: numOrNull(form, "cost"),
    downtime_hours: numOrNull(form, "downtime_hours"),
    description: str(form, "description"),
    cause: str(form, "cause"),
    fix: str(form, "fix"),
    started_at: str(form, "started_at") ? new Date(str(form, "started_at") + "+03:00").toISOString() : null,
    finished_at: str(form, "finished_at") ? new Date(str(form, "finished_at") + "+03:00").toISOString() : null,
  };
  if (!id) row.hours_at = await meterOf(db, machine_id);
  // نفذها: إذا ما انكتب ناخذ اسم الفني
  if (!row.done_by && row.technician_id) {
    const { data: w } = await db.from("workers").select("full_name").eq("id", row.technician_id as string).maybeSingle();
    row.done_by = w?.full_name ?? null;
  }
  const { data, error } = id
    ? await db.from("maintenance").update(row).eq("id", id).select("id").single()
    : await db.from("maintenance").insert(row).select("id, no").single();
  if (error) fail(back, dbError(error));
  await syncMachine(db, machine_id);
  if (!id && row.kind === "breakdown") {
    const { data: m } = await db.from("machines").select("code, name").eq("id", machine_id).maybeSingle();
    await notify(db, `🔧 بلاغ عطل #${(data as { no?: number }).no ?? ""}\n${m?.code}. ${m?.name}\n${MAINT_PRIORITY[row.priority as string]?.label ?? ""}\n${row.description ?? ""}`);
  }
  refresh(machine_id);
  ok(`/maintenance/${data.id}`, "انحفظ أمر الصيانة.");
}

// نقل أمر الصيانة للمرحلة الجاية بزر واحد
export async function setStage(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const stage = str(form, "stage")!;
  const back = str(form, "back") ?? `/maintenance/${id}`;
  const { data: r, error } = await db.from("maintenance").update({ stage }).eq("id", id).select("machine_id").single();
  if (error) fail(back, dbError(error));
  await syncMachine(db, r.machine_id);
  refresh(r.machine_id);
  redirect(back);
}

export async function deleteMaintenance(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { data: r } = await db.from("maintenance").select("machine_id, photo_path").eq("id", id).maybeSingle();
  const { error } = await db.from("maintenance").delete().eq("id", id);
  if (error) fail(`/maintenance/${id}`, dbError(error));
  if (r?.photo_path) await db.storage.from("maintenance").remove([r.photo_path]);
  if (r) await syncMachine(db, r.machine_id);
  refresh(r?.machine_id);
  ok("/maintenance", "انحذف أمر الصيانة.");
}

export async function issuePart(form: FormData) {
  const db = await supabase();
  const id = str(form, "maintenance_id")!;
  const back = `/maintenance/${id}`;
  const material = str(form, "material_id");
  const qty = numOrNull(form, "qty");
  if (!material || !qty) fail(back, "اختر القطعة واكتب الكمية.");
  const { error } = await db.rpc("issue_part", { p_maintenance: id, p_material: material, p_qty: qty });
  if (error) fail(back, error.message);
  revalidatePath(back);
  revalidatePath("/stock");
  redirect(back);
}

// ---------- صورة العطل ----------
export async function setMaintPhoto(id: string, files: { path: string }[]): Promise<{ error: string | null }> {
  const db = await supabase();
  const { data: old } = await db.from("maintenance").select("photo_path").eq("id", id).maybeSingle();
  const { error } = await db.from("maintenance").update({ photo_path: files[0]?.path ?? null }).eq("id", id);
  if (error) {
    await db.storage.from("maintenance").remove(files.map((f) => f.path));
    return { error: dbError(error) };
  }
  if (old?.photo_path && old.photo_path !== files[0]?.path) await db.storage.from("maintenance").remove([old.photo_path]);
  revalidatePath(`/maintenance/${id}`);
  revalidatePath("/maintenance/quick");
  return { error: null };
}

// ---------- بلاغ سريع من الموبايل ----------
export async function quickReport(form: FormData) {
  const db = await supabase();
  const me = await getMe();
  const back = "/maintenance/quick";
  const machine_id = str(form, "machine_id");
  const description = str(form, "description");
  if (!machine_id) fail(back, "اختر الماكنة.");
  if (!description) fail(back + `?machine=${machine_id}`, "اكتب شنو صار بكلمتين.");
  const priority = str(form, "stopped") === "yes" ? "urgent" : "normal";
  const { data, error } = await db
    .from("maintenance")
    .insert({ machine_id, kind: "breakdown", priority, description, reported_by: me.full_name, hours_at: await meterOf(db, machine_id) })
    .select("id, no")
    .single();
  if (error) fail(back, dbError(error));
  // الماكنة تصير عاطلة إذا واكفة (المشغل ما يقدر يغير حالة الماكنة، فنجرب وإذا ما صار عادي)
  if (priority === "urgent") await db.from("machines").update({ status: "broken" }).eq("id", machine_id);
  const { data: m } = await db.from("machines").select("code, name").eq("id", machine_id).maybeSingle();
  await notify(db, `🚨 بلاغ عطل #${data.no}${priority === "urgent" ? " (الماكنة واكفة)" : ""}\n${m?.code}. ${m?.name}\n${description}\nالمبلّغ: ${me.full_name}`);
  refresh(machine_id);
  redirect(`${back}?sent=${data.id}`);
}

// ---------- بنود الفحص ----------
export async function tickCheck(form: FormData) {
  const db = await supabase();
  const me = await getMe();
  const mid = str(form, "maintenance_id")!;
  const v = str(form, "ok");
  const { error } = await db
    .from("maintenance_checks")
    .update({ ok: v === null ? null : v === "yes", note: str(form, "note"), checked_at: v === null ? null : new Date().toISOString(), checked_by: v === null ? null : me.id })
    .eq("id", str(form, "id")!);
  if (error) fail(`/maintenance/${mid}`, dbError(error));
  revalidatePath(`/maintenance/${mid}`);
  redirect(`/maintenance/${mid}#checks`);
}

export async function addCheck(form: FormData) {
  const db = await supabase();
  const mid = str(form, "maintenance_id")!;
  const item = str(form, "item");
  if (!item) fail(`/maintenance/${mid}`, "اكتب البند.");
  const { count } = await db.from("maintenance_checks").select("id", { count: "exact", head: true }).eq("maintenance_id", mid);
  const { error } = await db.from("maintenance_checks").insert({ maintenance_id: mid, item, sort: (count ?? 0) + 1 });
  if (error) fail(`/maintenance/${mid}`, dbError(error));
  revalidatePath(`/maintenance/${mid}`);
  redirect(`/maintenance/${mid}#checks`);
}

export async function deleteCheck(form: FormData) {
  const db = await supabase();
  const mid = str(form, "maintenance_id")!;
  const { error } = await db.from("maintenance_checks").delete().eq("id", str(form, "id")!);
  if (error) fail(`/maintenance/${mid}`, dbError(error));
  revalidatePath(`/maintenance/${mid}`);
  redirect(`/maintenance/${mid}#checks`);
}

// ---------- الصيانة الدورية ----------
const checklistOf = (form: FormData) =>
  (str(form, "checklist") ?? "").split(/\r?\n/).map((s) => s.replace(/^[-•☐\s]+/, "").trim()).filter(Boolean);

export async function savePlan(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/maintenance/plans/${id}` : "/maintenance/plans";
  const machine_id = str(form, "machine_id");
  const task = str(form, "task");
  const everyD = numOrNull(form, "every_days");
  const everyH = numOrNull(form, "every_hours");
  if (!machine_id || !task) fail(back, "اختر الماكنة واكتب الشغلة.");
  if (!everyD && !everyH) fail(back, "اكتب كل كم يوم، أو كل كم ساعة شغل، أو الاثنين.");
  const last = str(form, "last_done");
  let lastH = numOrNull(form, "last_hours");
  if (lastH === null && everyH) lastH = await meterOf(db, machine_id);
  const row = {
    machine_id,
    task,
    every_days: everyD ? Math.round(everyD) : null,
    every_hours: everyH,
    last_done: last,
    last_hours: lastH,
    // الموعد المبدئي؛ الصفحات تحسبه من جديد حسب العداد
    next_due: everyD ? (last ? addDays(last, Math.round(everyD)) : today()) : today(),
    duration_hours: numOrNull(form, "duration_hours"),
    technician_id: str(form, "technician_id"),
    vendor_id: str(form, "vendor_id"),
    checklist: checklistOf(form),
    notes: str(form, "notes"),
  };
  const { data, error } = id
    ? await db.from("maintenance_plans").update(row).eq("id", id).select("id").single()
    : await db.from("maintenance_plans").insert(row).select("id").single();
  if (error) fail(back, dbError(error));
  revalidatePath("/maintenance", "layout");
  ok(`/maintenance/plans/${data.id}`, id ? "انحفظت الخطة." : "انضافت الخطة. ضيف قطعها إذا تحتاج.");
}

export async function deletePlan(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("maintenance_plans").delete().eq("id", str(form, "id")!);
  if (error) fail("/maintenance/plans", dbError(error));
  revalidatePath("/maintenance", "layout");
  ok("/maintenance/plans", "انحذفت الخطة.");
}

export async function addPlanPart(form: FormData) {
  const db = await supabase();
  const plan_id = str(form, "plan_id")!;
  const back = `/maintenance/plans/${plan_id}`;
  const material_id = str(form, "material_id");
  const qty = numOrNull(form, "qty");
  if (!material_id || !qty) fail(back, "اختر القطعة واكتب الكمية.");
  const { error } = await db.from("maintenance_plan_parts").insert({ plan_id, material_id, qty });
  if (error) fail(back, dbError(error));
  revalidatePath(back);
  redirect(back);
}

export async function deletePlanPart(form: FormData) {
  const db = await supabase();
  const plan_id = str(form, "plan_id")!;
  const { error } = await db.from("maintenance_plan_parts").delete().eq("id", str(form, "id")!);
  if (error) fail(`/maintenance/plans/${plan_id}`, dbError(error));
  revalidatePath(`/maintenance/plans/${plan_id}`);
  redirect(`/maintenance/plans/${plan_id}`);
}

// أمر صيانة من الخطة: ينسخ بنود الفحص ويصرف القطع. done = انجزت هسه، وإلا يبقى مفتوح للفني يأشر بنوده
async function fromPlan(db: Db, planId: string, done: boolean, form: FormData) {
  const { data: p } = await db.from("maintenance_plans").select("*").eq("id", planId).maybeSingle();
  if (!p) fail("/maintenance/plans", "الخطة غير موجودة.");
  let done_by = str(form, "done_by");
  if (!done_by && p.technician_id) {
    const { data: w } = await db.from("workers").select("full_name").eq("id", p.technician_id).maybeSingle();
    done_by = w?.full_name ?? null;
  }
  const { data: m, error } = await db
    .from("maintenance")
    .insert({
      machine_id: p.machine_id,
      kind: "periodic",
      stage: done ? "done" : "repairing",
      started_at: new Date().toISOString(),
      day: today(),
      plan_id: p.id,
      technician_id: p.technician_id,
      vendor_id: p.vendor_id,
      done_by,
      cost: numOrNull(form, "cost"),
      description: p.task,
      hours_at: await meterOf(db, p.machine_id),
    })
    .select("id")
    .single();
  if (error) fail("/maintenance/plans", dbError(error));
  const items: string[] = p.checklist ?? [];
  if (items.length) {
    await db.from("maintenance_checks").insert(
      items.map((item, i) => ({ maintenance_id: m.id, item, sort: i + 1, ok: done ? true : null, checked_at: done ? new Date().toISOString() : null })),
    );
  }
  const { data: issued, error: ie } = await db.rpc("issue_plan_parts", { p_maintenance: m.id });
  await syncMachine(db, p.machine_id);
  refresh(p.machine_id);
  return { id: m.id as string, task: p.task as string, issued: Number(issued ?? 0), issueError: ie ? dbError(ie) : null };
}

export async function donePlan(form: FormData) {
  const db = await supabase();
  const r = await fromPlan(db, str(form, "id")!, true, form);
  const back = str(form, "back") ?? "/maintenance/plans";
  ok(back, `انسجلت: ${r.task}${r.issued ? ` وانصرفت ${r.issued} قطعة من المخزن` : ""}${r.issueError ? `. القطع ما انصرفت: ${r.issueError}` : ""}`);
}

export async function startPlan(form: FormData) {
  const db = await supabase();
  const r = await fromPlan(db, str(form, "id")!, false, form);
  ok(`/maintenance/${r.id}`, `انفتح أمر صيانة: ${r.task}${r.issueError ? `. القطع ما انصرفت: ${r.issueError}` : ""}`);
}

// تفعيل أو إيقاف عدة خطط (مثلاً ماكنة انباعت)
export async function togglePlans(form: FormData) {
  const db = await supabase();
  const ids = list(form, "id");
  const active = str(form, "active") === "yes";
  if (ids.length) await db.from("maintenance_plans").update({ active }).in("id", ids);
  revalidatePath("/maintenance", "layout");
  redirect("/maintenance/plans");
}
