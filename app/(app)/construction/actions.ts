"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

const done = (path: string, msg: string): never => {
  revalidatePath("/construction");
  revalidatePath(path);
  redirect(path + "?ok=" + encodeURIComponent(msg));
};

export async function saveProject(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/construction/${id}` : "/construction";
  const row = {
    name: str(form, "name"),
    location: str(form, "location"),
    contractor: str(form, "contractor"),
    budget: numOrNull(form, "budget"),
    currency: str(form, "currency") ?? "IQD",
    start_day: str(form, "start_day"),
    end_day: str(form, "end_day"),
    status: str(form, "status") ?? "active",
    notes: str(form, "notes"),
  };
  if (!row.name) fail(back, "اكتب اسم مشروع البناء.");
  if (id) {
    const { error } = await db.from("build_projects").update(row).eq("id", id);
    if (error) fail(back, dbError(error));
    done(back, "انحفظ.");
  }
  const { data, error } = await db.from("build_projects").insert(row).select("id").single();
  if (error) fail(back, dbError(error));
  done(`/construction/${data.id}`, "انضاف مشروع البناء. هسه سجّل مصاريفه.");
}

export async function deleteProject(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  if (form.get("confirm") !== "yes") fail(`/construction/${id}`, "علّم مربع التأكيد قبل الحذف.");
  const { error } = await db.from("build_projects").delete().eq("id", id);
  if (error) fail(`/construction/${id}`, dbError(error));
  done("/construction", "انحذف المشروع ومصاريفه.");
}

export async function saveEntry(form: FormData) {
  const db = await supabase();
  const project_id = str(form, "project_id")!;
  const back = `/construction/${project_id}`;
  const row = {
    project_id,
    day: str(form, "day") ?? undefined,
    category: str(form, "category") ?? "materials",
    description: str(form, "description"),
    qty: numOrNull(form, "qty"),
    unit: str(form, "unit"),
    amount: numOrNull(form, "amount"),
    currency: str(form, "currency") ?? "IQD",
    payee: str(form, "payee"),
    method: str(form, "method") ?? "cash",
    account_id: str(form, "account_id"),
    note: str(form, "note"),
  };
  if (!row.description || !(Number(row.amount) > 0)) fail(back, "اكتب البيان والمبلغ.");
  const { error } = await db.from("build_entries").insert(row);
  if (error) fail(back, dbError(error));
  revalidatePath("/accounts/cash");
  done(back, "انسجل المصروف وطلع من الصندوق.");
}

export async function deleteEntry(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/construction/${str(form, "project_id")}`;
  const { error } = await db.from("build_entries").delete().eq("id", id);
  if (error) fail(back, dbError(error));
  revalidatePath("/accounts/cash");
  done(back, "انحذف المصروف.");
}

// لما يخلص البناء: كلفته كلها تصير أصل «مباني» وينحسب اندثاره كل شهر
export async function projectToAsset(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/construction/${id}`;
  const [{ data: p }, { data: t }] = await Promise.all([
    db.from("build_projects").select("id, no, name, location, currency, end_day, asset_id").eq("id", id).maybeSingle(),
    db.from("build_totals").select("spent").eq("project_id", id).maybeSingle(),
  ]);
  if (!p) fail("/construction", "المشروع غير موجود.");
  if (p.asset_id) redirect(`/assets/${p.asset_id}`);
  const cost = Number(t?.spent ?? 0);
  if (!(cost > 0)) fail(back, "ماكو مصاريف مسجلة بعملة المشروع حتى تتحول أصل.");
  const day = str(form, "day") ?? p.end_day ?? new Date().toISOString().slice(0, 10);
  const { data: a, error } = await db
    .from("assets")
    .insert({
      name: p.name,
      category: "buildings",
      cost,
      currency: p.currency,
      purchase_day: day,
      life_years: numOrNull(form, "life_years") ?? 25,
      location: p.location,
      notes: `من حسابات البناء، مشروع رقم ${p.no}`,
    })
    .select("id")
    .single();
  if (error) fail(back, dbError(error));
  const { error: e2 } = await db.from("build_projects").update({ asset_id: a.id, status: "done", end_day: day }).eq("id", id);
  if (e2) fail(back, dbError(e2));
  revalidatePath("/assets");
  done(back, "صار أصل «مباني»، واندثاره ينحسب كل شهر بالتقرير الشهري.");
}
