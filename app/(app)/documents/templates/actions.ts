"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

export async function saveTemplate(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/documents/templates/${id}` : "/documents/templates/new";
  const row = {
    name: str(form, "name"),
    category: str(form, "category") ?? "مخاطبات",
    kind: str(form, "kind") ?? "outgoing",
    subject: str(form, "subject"),
    to_line: str(form, "to_line"),
    body: str(form, "body"),
    cc: str(form, "cc"),
    sort: numOrNull(form, "sort") ?? 100,
    active: str(form, "active") !== "no",
    updated_at: new Date().toISOString(),
  };
  if (!row.name || !row.body) fail(back, "اكتب اسم النموذج ونص الكتاب.");
  const res = id
    ? await db.from("letter_templates").update(row).eq("id", id).select("id").single()
    : await db.from("letter_templates").insert(row).select("id").single();
  if (res.error) fail(back, dbError(res.error));
  revalidatePath("/documents/templates");
  redirect("/documents/templates?ok=" + encodeURIComponent("انحفظ النموذج."));
}

export async function deleteTemplate(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { data: t } = await db.from("letter_templates").select("builtin").eq("id", id).maybeSingle();
  const { error } = t?.builtin
    ? await db.from("letter_templates").update({ active: false }).eq("id", id)
    : await db.from("letter_templates").delete().eq("id", id);
  if (error) fail(`/documents/templates/${id}`, dbError(error));
  revalidatePath("/documents/templates");
  redirect("/documents/templates?ok=" + encodeURIComponent(t?.builtin ? "انخفى النموذج." : "انحذف النموذج."));
}
