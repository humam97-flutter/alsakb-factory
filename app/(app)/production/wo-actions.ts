"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { checklistOf, linesToChecklist } from "@/lib/production";
import { supabase } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof supabase>>;
const backOf = (form: FormData, fallback: string) => str(form, "back") ?? fallback;
const done = (back: string, ok?: string) => {
  revalidatePath(back.split("?")[0]);
  if (ok) redirect(back.split("?")[0] + "?ok=" + encodeURIComponent(ok));
};

// العامل الحالي إذا حسابه مربوط بعامل
async function myWorker(db: Db) {
  const me = await getMe();
  const { data } = await db.from("profiles").select("worker_id").eq("id", me.id).maybeSingle();
  return (data?.worker_id as string | null) ?? null;
}

// ---------- مؤقت الوقت ----------
export async function startTimer(form: FormData) {
  const db = await supabase();
  const stageId = str(form, "stage_id")!;
  const back = backOf(form, "/floor");
  const kind = str(form, "kind") ?? "work";
  const worker = str(form, "worker_id") ?? (await myWorker(db));
  if (!worker) fail(back, "اختر العامل أولاً.");
  if (kind === "down" && !str(form, "reason")) fail(back, "اختر سبب التوقف.");
  const { data: s } = await db.from("work_order_stages").select("id, order_id, status, worker_id").eq("id", stageId).maybeSingle();
  if (!s) fail(back, "المرحلة غير موجودة.");
  const now = new Date().toISOString();
  // العامل يشتغل على شي واحد بالوقت: نسد أي مؤقت مفتوح إله
  await db.from("stage_time_logs").update({ ended_at: now }).eq("worker_id", worker).is("ended_at", null);
  const { error } = await db.from("stage_time_logs").insert({ stage_id: stageId, order_id: s.order_id, worker_id: worker, kind, reason: str(form, "reason"), started_at: now });
  if (error) fail(back, dbError(error));
  if (s.status === "waiting" || !s.worker_id) {
    await db.from("work_order_stages").update({ status: "working", worker_id: s.worker_id ?? worker }).eq("id", stageId).neq("status", "done");
  }
  await db.from("work_orders").update({ status: "in_progress" }).eq("id", s.order_id).eq("status", "new");
  revalidatePath(`/orders/${s.order_id}`);
  done(back);
}

export async function stopTimer(form: FormData) {
  const db = await supabase();
  const back = backOf(form, "/floor");
  const id = str(form, "log_id")!;
  const { data: log, error } = await db.from("stage_time_logs").update({ ended_at: new Date().toISOString(), note: str(form, "note") ?? undefined }).eq("id", id).is("ended_at", null).select("stage_id, order_id").maybeSingle();
  if (error) fail(back, dbError(error));
  if (log) {
    const add = numOrNull(form, "qty_done");
    const rej = numOrNull(form, "qty_rejected");
    if (add || rej) await addQty(db, log.stage_id, add ?? 0, rej ?? 0);
    if (str(form, "finish") === "yes") await db.from("work_order_stages").update({ status: "done" }).eq("id", log.stage_id);
    revalidatePath(`/orders/${log.order_id}`);
  }
  done(back);
}

export async function deleteTimeLog(form: FormData) {
  const db = await supabase();
  const back = backOf(form, "/production/dashboard");
  const { error } = await db.from("stage_time_logs").delete().eq("id", str(form, "id")!);
  if (error) fail(back, dbError(error));
  done(back);
}

// تسجيل يدوي لوقت نسوه
export async function addTimeLog(form: FormData) {
  const db = await supabase();
  const back = backOf(form, "/orders");
  const stageId = str(form, "stage_id")!;
  const minutes = numOrNull(form, "minutes");
  if (!minutes || minutes <= 0) fail(back, "اكتب المدة بالدقائق.");
  const day = str(form, "day") ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Baghdad" });
  const start = new Date(`${day}T08:00:00+03:00`);
  const { data: s } = await db.from("work_order_stages").select("order_id").eq("id", stageId).maybeSingle();
  if (!s) fail(back, "المرحلة غير موجودة.");
  const { error } = await db.from("stage_time_logs").insert({
    stage_id: stageId, order_id: s.order_id, worker_id: str(form, "worker_id"), kind: str(form, "kind") ?? "work", reason: str(form, "reason"),
    started_at: start.toISOString(), ended_at: new Date(start.getTime() + minutes * 60000).toISOString(), note: "تسجيل يدوي",
  });
  if (error) fail(back, dbError(error));
  done(back);
}

// ---------- الكمية المنجزة والمرفوضة ----------
async function addQty(db: Db, stageId: string, add: number, rej: number) {
  const { data: s } = await db.from("work_order_stages").select("qty_done, qty_rejected, order:work_orders(qty)").eq("id", stageId).maybeSingle();
  if (!s) return;
  const qd = Math.max(0, Number(s.qty_done) + add);
  const qr = Math.max(0, Number(s.qty_rejected) + rej);
  const total = Number((s.order as unknown as { qty: number | null } | null)?.qty ?? 0);
  const patch: Record<string, unknown> = { qty_done: qd, qty_rejected: qr };
  if (total > 0) patch.progress = Math.min(100, Math.round((qd / total) * 100));
  await db.from("work_order_stages").update(patch).eq("id", stageId);
}

export async function reportQty(form: FormData) {
  const db = await supabase();
  const back = backOf(form, "/floor");
  await addQty(db, str(form, "stage_id")!, numOrNull(form, "qty_done") ?? 0, numOrNull(form, "qty_rejected") ?? 0);
  done(back);
}

// ---------- تعليمات المرحلة وقائمة الفحص ----------
export async function saveStageDetails(form: FormData) {
  const db = await supabase();
  const id = str(form, "stage_id")!;
  const back = backOf(form, "/orders");
  const { data: s } = await db.from("work_order_stages").select("checklist").eq("id", id).maybeSingle();
  const { error } = await db.from("work_order_stages").update({
    instructions: str(form, "instructions"),
    checklist: linesToChecklist(str(form, "checklist"), checklistOf(s?.checklist)),
    work_center_id: form.has("work_center_id") ? str(form, "work_center_id") : undefined,
    plan_hours: form.has("plan_hours") ? numOrNull(form, "plan_hours") : undefined,
  }).eq("id", id);
  if (error) fail(back, dbError(error));
  done(back);
}

export async function toggleCheck(form: FormData) {
  const db = await supabase();
  const id = str(form, "stage_id")!;
  const back = backOf(form, "/floor");
  const i = Number(str(form, "i"));
  const { data: s } = await db.from("work_order_stages").select("checklist").eq("id", id).maybeSingle();
  const list = checklistOf(s?.checklist);
  if (list[i]) list[i].ok = !list[i].ok;
  const { error } = await db.from("work_order_stages").update({ checklist: list }).eq("id", id);
  if (error) fail(back, dbError(error));
  done(back);
}

export async function moveStage(form: FormData) {
  const db = await supabase();
  const orderId = str(form, "order_id")!;
  const back = `/orders/${orderId}`;
  const dir = str(form, "dir") === "up" ? -1 : 1;
  const { data: ss } = await db.from("work_order_stages").select("id, position").eq("order_id", orderId).order("position");
  const list = ss ?? [];
  const i = list.findIndex((s) => s.id === str(form, "stage_id"));
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  // الموقع فريد: ننقل لموقع مؤقت أول
  const a = list[i], b = list[j];
  await db.from("work_order_stages").update({ position: -1 }).eq("id", a.id);
  await db.from("work_order_stages").update({ position: a.position }).eq("id", b.id);
  const { error } = await db.from("work_order_stages").update({ position: b.position }).eq("id", a.id);
  if (error) fail(back, dbError(error));
  done(back);
}

// ---------- إيقاف واستئناف الأمر ----------
export async function holdOrder(form: FormData) {
  const db = await supabase();
  const id = str(form, "order_id")!;
  const back = `/orders/${id}`;
  const reason = str(form, "reason");
  if (!reason) fail(back, "اكتب سبب الإيقاف.");
  const { error } = await db.from("work_orders").update({ status: "on_hold", hold_reason: reason }).eq("id", id);
  if (error) fail(back, dbError(error));
  // المؤقتات المفتوحة على الأمر تنسد
  await db.from("stage_time_logs").update({ ended_at: new Date().toISOString() }).eq("order_id", id).is("ended_at", null);
  done(back, "الأمر متوقف");
}

export async function resumeOrder(form: FormData) {
  const db = await supabase();
  const id = str(form, "order_id")!;
  const back = `/orders/${id}`;
  const { data: st } = await db.from("work_order_stages").select("status").eq("order_id", id);
  const started = (st ?? []).some((s) => s.status !== "waiting");
  const { error } = await db.from("work_orders").update({ status: started ? "in_progress" : "new" }).eq("id", id);
  if (error) fail(back, dbError(error));
  done(back, "رجع الأمر للشغل");
}

// ---------- نسخ أمر (لطلب متكرر) ----------
export async function duplicateOrder(form: FormData) {
  const db = await supabase();
  const id = str(form, "order_id")!;
  const back = `/orders/${id}`;
  const { data: o } = await db.from("work_orders").select("*").eq("id", id).maybeSingle();
  if (!o) fail(back, "الأمر غير موجود.");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Baghdad" });
  const { data: n, error } = await db.from("work_orders").insert({
    client: o.client, client_phone: o.client_phone, customer_id: o.customer_id, product: o.product, qty: o.qty, unit: o.unit,
    priority: o.priority, owner_id: o.owner_id, machines: o.machines, notes: o.notes, weight_kg: o.weight_kg, product_type: o.product_type,
    drawing_ref: o.drawing_ref, project_id: o.project_id, routing_id: o.routing_id, start_date: today, status: "new",
  }).select("id").single();
  if (error) fail(back, dbError(error));
  // نبدل المراحل الافتراضية بمراحل الأمر الأصلي
  const { data: ss } = await db.from("work_order_stages").select("position, name, machine_id, work_center_id, plan_hours, weight_pct, instructions, checklist").eq("order_id", id).order("position");
  await db.from("work_order_stages").delete().eq("order_id", n.id);
  if (ss?.length) {
    await db.from("work_order_stages").insert(ss.map((s) => ({ ...s, order_id: n.id, checklist: checklistOf(s.checklist).map((c) => ({ t: c.t, ok: false })) })));
  }
  const { data: bom } = await db.from("work_order_materials").select("material_id, description, qty_plan, unit, note").eq("order_id", id);
  if (bom?.length) await db.from("work_order_materials").insert(bom.map((b) => ({ ...b, order_id: n.id })));
  revalidatePath("/orders");
  redirect(`/orders/${n.id}?ok=` + encodeURIComponent("انعمل أمر جديد بنفس المراحل والمواد. عدّل الكمية والموعد."));
}

// ---------- مسار التصنيع ----------
export async function applyRouting(form: FormData) {
  const db = await supabase();
  const orderId = str(form, "order_id")!;
  const back = backOf(form, `/orders/${orderId}`);
  const rid = str(form, "routing_id");
  if (!rid) fail(back, "اختر مسار التصنيع.");
  const { data: ss } = await db.from("work_order_stages").select("id, status").eq("order_id", orderId);
  if ((ss ?? []).some((s) => s.status !== "waiting")) fail(back, "الشغل بدأ على هذا الأمر. عدّل المراحل يدوياً.");
  const [{ data: r }, { data: steps }] = await Promise.all([
    db.from("routings").select("id, product_type").eq("id", rid).maybeSingle(),
    db.from("routing_steps").select("*").eq("routing_id", rid).order("position"),
  ]);
  if (!r || !steps?.length) fail(back, "المسار فارغ.");
  const del = await db.from("work_order_stages").delete().eq("order_id", orderId);
  if (del.error) fail(back, dbError(del.error));
  const { error } = await db.from("work_order_stages").insert(steps.map((s, i) => ({
    order_id: orderId, position: i + 1, name: s.name, work_center_id: s.work_center_id, machine_id: s.machine_id,
    plan_hours: s.plan_hours, weight_pct: s.weight_pct, instructions: s.instructions,
    checklist: ((s.checklist as string[]) ?? []).map((t) => ({ t, ok: false })),
  })));
  if (error) fail(back, dbError(error));
  await db.from("work_orders").update({ routing_id: rid, ...(r.product_type ? { product_type: r.product_type } : {}) }).eq("id", orderId);
  done(back, "انطبق مسار التصنيع. خطط التواريخ من «خطة الإنتاج».");
}

// يحفظ مراحل أمر كمسار جديد حتى ينعاد استعماله
export async function routingFromOrder(form: FormData) {
  const db = await supabase();
  const orderId = str(form, "order_id")!;
  const back = `/orders/${orderId}`;
  const { data: o } = await db.from("work_orders").select("product, product_type").eq("id", orderId).maybeSingle();
  const { data: ss } = await db.from("work_order_stages").select("name, work_center_id, machine_id, plan_hours, weight_pct, instructions, checklist").eq("order_id", orderId).order("position");
  if (!o || !ss?.length) fail(back, "ما اكو مراحل حتى تنحفظ.");
  const { data: r, error } = await db.from("routings").insert({ name: str(form, "name") ?? o.product, product_type: o.product_type }).select("id").single();
  if (error) fail(back, dbError(error));
  const ins = await db.from("routing_steps").insert(ss.map((s, i) => ({ ...s, routing_id: r.id, position: i + 1, checklist: checklistOf(s.checklist).map((c) => c.t) })));
  if (ins.error) fail(back, dbError(ins.error));
  redirect(`/production/routings/${r.id}?ok=` + encodeURIComponent("انحفظ المسار"));
}

export async function saveRouting(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const row = { name: str(form, "name") ?? "مسار جديد", product_type: str(form, "product_type"), notes: str(form, "notes"), active: str(form, "active") !== "no" };
  const res = id ? await db.from("routings").update(row).eq("id", id).select("id").single() : await db.from("routings").insert(row).select("id").single();
  if (res.error) fail(id ? `/production/routings/${id}` : "/production/routings", dbError(res.error));
  revalidatePath("/production/routings");
  redirect(`/production/routings/${res.data.id}?ok=` + encodeURIComponent("انحفظ"));
}

export async function deleteRouting(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("routings").delete().eq("id", str(form, "id")!);
  if (error) fail(`/production/routings/${str(form, "id")}`, dbError(error));
  revalidatePath("/production/routings");
  redirect("/production/routings");
}

export async function saveRoutingStep(form: FormData) {
  const db = await supabase();
  const rid = str(form, "routing_id")!;
  const back = `/production/routings/${rid}`;
  const id = str(form, "id");
  const name = str(form, "name");
  if (!name) fail(back, "اكتب اسم المرحلة.");
  const row = {
    routing_id: rid, name, work_center_id: str(form, "work_center_id"), machine_id: str(form, "machine_id"),
    plan_hours: numOrNull(form, "plan_hours"), weight_pct: numOrNull(form, "weight_pct"), instructions: str(form, "instructions"),
    checklist: (str(form, "checklist") ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
  };
  let error;
  if (id) ({ error } = await db.from("routing_steps").update(row).eq("id", id));
  else {
    const { data: last } = await db.from("routing_steps").select("position").eq("routing_id", rid).order("position", { ascending: false }).limit(1).maybeSingle();
    ({ error } = await db.from("routing_steps").insert({ ...row, position: (last?.position ?? 0) + 1 }));
  }
  if (error) fail(back, dbError(error));
  done(back);
}

export async function deleteRoutingStep(form: FormData) {
  const db = await supabase();
  const rid = str(form, "routing_id")!;
  const { error } = await db.from("routing_steps").delete().eq("id", str(form, "id")!);
  if (error) fail(`/production/routings/${rid}`, dbError(error));
  done(`/production/routings/${rid}`);
}

export async function moveRoutingStep(form: FormData) {
  const db = await supabase();
  const rid = str(form, "routing_id")!;
  const dir = str(form, "dir") === "up" ? -1 : 1;
  const { data: ss } = await db.from("routing_steps").select("id, position").eq("routing_id", rid).order("position");
  const list = ss ?? [];
  const i = list.findIndex((s) => s.id === str(form, "id"));
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  await db.from("routing_steps").update({ position: list[j].position }).eq("id", list[i].id);
  await db.from("routing_steps").update({ position: list[i].position }).eq("id", list[j].id);
  done(`/production/routings/${rid}`);
}

// ---------- قائمة المواد المخططة ----------
export async function addBomLine(form: FormData) {
  const db = await supabase();
  const orderId = str(form, "order_id")!;
  const back = `/orders/${orderId}`;
  const qty = numOrNull(form, "qty_plan");
  if (!qty || qty <= 0) fail(back, "اكتب الكمية المطلوبة.");
  const material_id = str(form, "material_id");
  const description = str(form, "description");
  if (!material_id && !description) fail(back, "اختر المادة أو اكتب وصفها.");
  const { error } = await db.from("work_order_materials").insert({ order_id: orderId, material_id, description, qty_plan: qty, unit: str(form, "unit"), stage_id: str(form, "stage_id"), note: str(form, "note") });
  if (error) fail(back, dbError(error));
  done(back);
}

export async function deleteBomLine(form: FormData) {
  const db = await supabase();
  const orderId = str(form, "order_id")!;
  const { error } = await db.from("work_order_materials").delete().eq("id", str(form, "id")!);
  if (error) fail(`/orders/${orderId}`, dbError(error));
  done(`/orders/${orderId}`);
}
