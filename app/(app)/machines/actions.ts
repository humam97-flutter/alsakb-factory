"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

export async function saveMachine(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/machines/${id}/edit` : "/machines/new";
  const name = str(form, "name");
  const code = str(form, "code");
  if (!name || !code) fail(back, "اكتب رقم الماكنة واسمها.");
  const year = numOrNull(form, "year_made");
  const row = {
    code,
    name,
    capacity: str(form, "capacity"),
    status: str(form, "status") ?? "running",
    operator_id: str(form, "operator_id"),
    work_center_id: str(form, "work_center_id"),
    brand: str(form, "brand"),
    model: str(form, "model"),
    serial_no: str(form, "serial_no"),
    year_made: year === null ? null : Math.round(year),
    supplier: str(form, "supplier"),
    hours_base: numOrNull(form, "hours_base") ?? 0,
    hours_day: numOrNull(form, "hours_day") ?? 8,
    next_service: str(form, "next_service"),
    hour_rate: numOrNull(form, "hour_rate") ?? 0,
    notes: str(form, "notes"),
    needs_air: str(form, "needs_air") === "yes",
    air_pressure_bar: numOrNull(form, "air_pressure_bar"),
    air_flow_lpm: numOrNull(form, "air_flow_lpm"),
    air_source: str(form, "air_source"),
    air_notes: str(form, "air_notes"),
    needs_hydraulic: str(form, "needs_hydraulic") === "yes",
    hyd_pressure_bar: numOrNull(form, "hyd_pressure_bar"),
    hyd_oil_type: str(form, "hyd_oil_type"),
    hyd_tank_l: numOrNull(form, "hyd_tank_l"),
    hyd_pump: str(form, "hyd_pump"),
    hyd_notes: str(form, "hyd_notes"),
  };
  const { data, error } = id
    ? await db.from("machines").update(row).eq("id", id).select("id").single()
    : await db.from("machines").insert(row).select("id").single();
  if (error) fail(back, dbError(error));
  revalidatePath("/machines");
  redirect(`/machines/${data.id}?ok=` + encodeURIComponent("انحفظت الماكنة."));
}

// ---------- صورة الماكنة ----------
export async function setMachinePhoto(machineId: string, files: { path: string }[]): Promise<{ error: string | null }> {
  const db = await supabase();
  const { data: old } = await db.from("machines").select("photo_path").eq("id", machineId).maybeSingle();
  const { error } = await db.from("machines").update({ photo_path: files[0]?.path ?? null }).eq("id", machineId);
  if (error) {
    await db.storage.from("machines").remove(files.map((f) => f.path));
    return { error: dbError(error) };
  }
  if (old?.photo_path && old.photo_path !== files[0]?.path) await db.storage.from("machines").remove([old.photo_path]);
  revalidatePath(`/machines/${machineId}`, "layout");
  revalidatePath("/machines");
  return { error: null };
}

export async function removeMachinePhoto(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { data: old } = await db.from("machines").select("photo_path").eq("id", id).maybeSingle();
  await db.from("machines").update({ photo_path: null }).eq("id", id);
  if (old?.photo_path) await db.storage.from("machines").remove([old.photo_path]);
  revalidatePath(`/machines/${id}`, "layout");
  redirect(`/machines/${id}/edit?ok=` + encodeURIComponent("انشالت الصورة."));
}

// ---------- الأجزاء ----------
export async function savePart(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const machine_id = str(form, "machine_id")!;
  const back = id ? `/machines/${machine_id}/parts/${id}` : `/machines/${machine_id}/parts`;
  const name = str(form, "name");
  if (!name) fail(back, "اكتب اسم الجزء.");
  const lifeD = numOrNull(form, "life_days");
  const row = {
    machine_id,
    name,
    part_no: str(form, "part_no"),
    maker: str(form, "maker"),
    spec: str(form, "spec"),
    qty: numOrNull(form, "qty") ?? 1,
    life_hours: numOrNull(form, "life_hours"),
    life_days: lifeD === null ? null : Math.round(lifeD),
    material_id: str(form, "material_id"),
    notes: str(form, "notes"),
    // التركيب يتعدل من هنا بس إذا ما بيه سجل تبديل (بعدها يمشي ويا السجل)
    ...(form.has("installed_on") ? { installed_on: str(form, "installed_on"), installed_hours: numOrNull(form, "installed_hours") } : {}),
  };
  const { data, error } = id
    ? await db.from("machine_parts").update(row).eq("id", id).select("id").single()
    : await db.from("machine_parts").insert(row).select("id").single();
  if (error) fail(back, dbError(error));
  revalidatePath(`/machines/${machine_id}`, "layout");
  redirect(id ? `/machines/${machine_id}/parts/${data.id}?ok=` + encodeURIComponent("انحفظ الجزء.") : `/machines/${machine_id}/parts?ok=` + encodeURIComponent(`انضاف: ${name}`));
}

export async function deletePart(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const machine_id = str(form, "machine_id")!;
  if (str(form, "confirm") !== "yes") fail(`/machines/${machine_id}/parts/${id}`, "أشّر على التأكيد قبل الحذف.");
  const { error } = await db.from("machine_parts").delete().eq("id", id);
  if (error) fail(`/machines/${machine_id}/parts/${id}`, dbError(error));
  revalidatePath(`/machines/${machine_id}`, "layout");
  redirect(`/machines/${machine_id}/parts?ok=` + encodeURIComponent("انحذف الجزء."));
}

// ---------- تبديل قطعة ----------
// يسجل التبديل، ويفتح صيانة «تبديل قطعة» منجزة حتى تنحسب الكلفة ووقت التوقف، ويصرف القطعة من المخزن إذا انطلب
export async function addPartChange(form: FormData) {
  const db = await supabase();
  const part_id = str(form, "part_id")!;
  const back = str(form, "back") ?? "/machines";
  const { data: p } = await db.from("machine_parts").select("id, name, part_no, machine_id, material_id, qty").eq("id", part_id).maybeSingle();
  if (!p) fail(back, "الجزء غير موجود.");
  const day = str(form, "day") ?? today();
  let hours_at = numOrNull(form, "hours_at");
  if (hours_at === null && day === today()) {
    const { data: u } = await db.from("machine_usage").select("hours_total").eq("machine_id", p.machine_id).maybeSingle();
    hours_at = u ? Number(u.hours_total) : null;
  }
  const notes = str(form, "notes");
  const done_by = str(form, "done_by");
  const { data: m, error: me } = await db
    .from("maintenance")
    .insert({
      machine_id: p.machine_id,
      kind: "part",
      state: "done",
      day,
      done_by,
      cost: numOrNull(form, "cost"),
      downtime_hours: numOrNull(form, "downtime_hours"),
      description: `تبديل: ${p.name}${p.part_no ? ` (${p.part_no})` : ""}${notes ? ` — ${notes}` : ""}`,
    })
    .select("id")
    .single();
  if (me) fail(back, dbError(me));
  const { error } = await db.from("part_changes").insert({
    part_id,
    machine_id: p.machine_id,
    day,
    hours_at,
    reason: str(form, "reason") ?? "wear",
    maintenance_id: m.id,
    done_by,
    notes,
  });
  if (error) {
    await db.from("maintenance").delete().eq("id", m.id);
    fail(back, dbError(error));
  }
  let msg = `انسجل تبديل ${p.name}.`;
  if (str(form, "issue") === "yes" && p.material_id) {
    const { error: ie } = await db.rpc("issue_part", { p_maintenance: m.id, p_material: p.material_id, p_qty: Number(p.qty) || 1 });
    msg += ie ? ` ما انصرفت من المخزن: ${dbError(ie)}` : " وانصرفت من المخزن.";
  }
  revalidatePath(`/machines/${p.machine_id}`, "layout");
  revalidatePath("/maintenance");
  redirect(back + (back.includes("?") ? "&" : "?") + "ok=" + encodeURIComponent(msg));
}

export async function deletePartChange(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = str(form, "back") ?? "/machines";
  const { data: c } = await db.from("part_changes").select("maintenance_id, machine_id").eq("id", id).maybeSingle();
  if (!c) fail(back, "السجل غير موجود.");
  const { error } = await db.from("part_changes").delete().eq("id", id);
  if (error) fail(back, dbError(error));
  // الصيانة اللي انفتحت ويا التبديل تنحذف وياه (وقطع المخزن ترجع بحذف حركتها)
  if (c.maintenance_id) await db.from("maintenance").delete().eq("id", c.maintenance_id).eq("kind", "part");
  revalidatePath(`/machines/${c.machine_id}`, "layout");
  revalidatePath("/maintenance");
  redirect(back);
}

// ---------- ساعات وأيام العمل ----------
export async function saveHours(form: FormData) {
  const db = await supabase();
  const machine_id = str(form, "machine_id")!;
  const back = `/machines/${machine_id}/hours`;
  const hours = numOrNull(form, "hours");
  if (!hours || hours <= 0 || hours > 24) fail(back, "الساعات لازم تكون بين 0 و 24.");
  const { error } = await db
    .from("machine_hours")
    .upsert({ machine_id, day: str(form, "day") ?? today(), hours, notes: str(form, "notes") }, { onConflict: "machine_id,day" });
  if (error) fail(back, dbError(error));
  revalidatePath(`/machines/${machine_id}`, "layout");
  revalidatePath("/machines");
  redirect(back + "?ok=" + encodeURIComponent("انسجلت الساعات."));
}

export async function deleteHours(form: FormData) {
  const db = await supabase();
  const machine_id = str(form, "machine_id")!;
  const { error } = await db.from("machine_hours").delete().eq("machine_id", machine_id).eq("day", str(form, "day")!);
  if (error) fail(`/machines/${machine_id}/hours`, dbError(error));
  revalidatePath(`/machines/${machine_id}`, "layout");
  redirect(`/machines/${machine_id}/hours`);
}

export async function saveMaintenance(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/maintenance/${id}` : "/maintenance/new";
  const machine_id = str(form, "machine_id");
  if (!machine_id) fail(back, "اختر الماكنة.");
  const row = {
    machine_id,
    kind: str(form, "kind") ?? "breakdown",
    state: str(form, "state") ?? "open",
    day: str(form, "day") ?? undefined,
    done_by: str(form, "done_by"),
    cost: numOrNull(form, "cost"),
    downtime_hours: numOrNull(form, "downtime_hours"),
    description: str(form, "description"),
  };
  const { error } = id ? await db.from("maintenance").update(row).eq("id", id) : await db.from("maintenance").insert(row);
  if (error) fail(back, dbError(error));
  // عطل جديد يجعل الماكنة «عاطلة»، وإنجازه يرجعها «تعمل»
  if (row.kind === "breakdown" && row.state !== "done") {
    await db.from("machines").update({ status: "broken" }).eq("id", machine_id);
  } else if (row.state === "done") {
    await db.from("machines").update({ status: "running" }).eq("id", machine_id).in("status", ["broken", "maintenance"]);
  } else {
    await db.from("machines").update({ status: "maintenance" }).eq("id", machine_id).eq("status", "running");
  }
  revalidatePath("/maintenance");
  revalidatePath("/machines");
  redirect("/maintenance");
}
