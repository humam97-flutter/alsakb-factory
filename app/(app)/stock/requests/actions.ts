"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { dbError, fail, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

// طلب مواد من أي قسم. lines = JSON [{material_id, qty}]
export async function saveMaterialRequest(form: FormData) {
  await getMe();
  const db = await supabase();
  const back = "/stock/requests/new";
  let lines: { material_id: string; qty: number }[] = [];
  try {
    lines = JSON.parse(str(form, "lines") ?? "[]");
  } catch {
    fail(back, "بيانات البنود غير صالحة.");
  }
  lines = lines.filter((l) => l.material_id && Number(l.qty) > 0);
  if (!lines.length) fail(back, "ضيف مادة وحدة على الأقل.");
  const { data: r, error } = await db
    .from("material_requests")
    .insert({ store_id: str(form, "store_id"), order_id: str(form, "order_id"), requester: str(form, "requester"), needed_by: str(form, "needed_by"), note: str(form, "note") })
    .select("id")
    .single();
  if (error) fail(back, dbError(error));
  const { error: e2 } = await db.from("material_request_lines").insert(lines.map((l) => ({ request_id: r.id, material_id: l.material_id, qty: Number(l.qty) })));
  if (e2) {
    await db.from("material_requests").delete().eq("id", r.id);
    fail(back, dbError(e2));
  }
  revalidatePath("/stock/requests");
  revalidatePath("/", "layout");
  redirect(`/stock/requests/${r.id}?ok=` + encodeURIComponent("انرفع الطلب لأمين المخزن."));
}

// الموافقة: الكميات بالحقول qty_<line id>، وممكن أقل من المطلوب أو صفر لبند ما يتوفر
export async function approveMaterialRequest(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/stock/requests/${id}`;
  const lines = [...form.entries()]
    .filter(([k]) => k.startsWith("qty_"))
    .map(([k, v]) => ({ line_id: k.slice(4), qty: Number(v) || 0 }));
  const { data, error } = await db.rpc("approve_material_request", { p_id: id, p_lines: lines, p_note: str(form, "decision_note") });
  if (error) fail(back, dbError(error));
  revalidatePath("/stock");
  revalidatePath("/stock/requests");
  revalidatePath("/", "layout");
  redirect(`/stock/vouchers/${data}?ok=` + encodeURIComponent("انوافق على الطلب وانصرفت المواد."));
}

export async function rejectMaterialRequest(form: FormData) {
  const me = await getMe();
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/stock/requests/${id}`;
  const note = str(form, "decision_note");
  if (!note) fail(back, "اكتب سبب الرفض حتى يعرف صاحب الطلب.");
  const { error } = await db
    .from("material_requests")
    .update({ status: "rejected", decision_note: note, decided_by: me.id, decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pending");
  if (error) fail(back, dbError(error));
  revalidatePath("/stock/requests");
  revalidatePath("/", "layout");
  redirect(back + "?ok=" + encodeURIComponent("انرفض الطلب."));
}

export async function cancelMaterialRequest(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { error } = await db.from("material_requests").update({ status: "cancelled" }).eq("id", id).eq("status", "pending");
  if (error) fail(`/stock/requests/${id}`, dbError(error));
  revalidatePath("/stock/requests");
  revalidatePath("/", "layout");
  redirect("/stock/requests?ok=" + encodeURIComponent("انلغى الطلب."));
}
