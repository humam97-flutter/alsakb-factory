"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

export async function saveDelivery(form: FormData) {
  const db = await supabase();
  const order_id = str(form, "order_id");
  const back = "/deliveries/new" + (order_id ? `?order=${order_id}` : "");
  const lines: { description: string; qty: number; unit: string | null; weight_kg: number | null; position: number }[] = [];
  for (let i = 0; i < 15; i++) {
    const description = str(form, `desc_${i}`);
    const qty = numOrNull(form, `qty_${i}`);
    if (!description && !qty) continue;
    if (!description || !qty || qty <= 0) fail(back, `السطر ${i + 1}: اكتب الوصف والكمية.`);
    lines.push({ description, qty, unit: str(form, `unit_${i}`), weight_kg: numOrNull(form, `kg_${i}`), position: i });
  }
  if (!lines.length) fail(back, "اكتب سطر واحد على الأقل.");
  let customer_id = str(form, "customer_id");
  let project_id: string | null = null;
  if (order_id) {
    const { data: o } = await db.from("work_orders").select("customer_id, project_id").eq("id", order_id).maybeSingle();
    customer_id = customer_id ?? o?.customer_id ?? null;
    project_id = o?.project_id ?? null;
  }
  const { data: note, error } = await db
    .from("delivery_notes")
    .insert({
      day: str(form, "day") ?? undefined, order_id, customer_id, project_id, invoice_id: str(form, "invoice_id"),
      receiver: str(form, "receiver"), receiver_phone: str(form, "receiver_phone"), vehicle: str(form, "vehicle"),
      driver: str(form, "driver"), site: str(form, "site"), notes: str(form, "notes"),
    })
    .select("id")
    .single();
  if (error) fail(back, dbError(error));
  const { error: e2 } = await db.from("delivery_lines").insert(lines.map((l) => ({ ...l, note_id: note.id })));
  if (e2) {
    await db.from("delivery_notes").delete().eq("id", note.id);
    fail(back, dbError(e2));
  }
  // إذا انسلم كل الأمر، نعلّمه «تم التسليم»
  if (order_id && form.get("mark_delivered") === "on") {
    await db.from("work_orders").update({ status: "delivered" }).eq("id", order_id);
    revalidatePath(`/orders/${order_id}`);
  }
  revalidatePath("/deliveries");
  redirect(`/deliveries/${note.id}?ok=` + encodeURIComponent("انحفظ وصل التسليم."));
}

export async function deleteDelivery(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { error } = await db.from("delivery_notes").delete().eq("id", id);
  if (error) fail(`/deliveries/${id}`, dbError(error));
  revalidatePath("/deliveries");
  redirect("/deliveries?ok=" + encodeURIComponent("انحذف الوصل."));
}
