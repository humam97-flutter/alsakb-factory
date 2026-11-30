"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOr0, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

const fields = (form: FormData) => ({
  name: str(form, "name"),
  category: str(form, "category") ?? "equipment",
  purchase_day: str(form, "purchase_day") ?? undefined,
  cost: numOr0(form, "cost"),
  currency: str(form, "currency") ?? "IQD",
  life_years: numOrNull(form, "life_years") ?? 5,
  salvage: numOr0(form, "salvage"),
  supplier_id: str(form, "supplier_id"),
  machine_id: str(form, "machine_id"),
  serial_no: str(form, "serial_no"),
  location: str(form, "location"),
  ...(form.has("store_id") ? { store_id: str(form, "store_id") } : {}),
  custodian: str(form, "custodian"),
  notes: str(form, "notes"),
});

export async function saveAsset(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/assets/${id}` : "/assets";
  const row = fields(form);
  if (!row.name || !(row.cost > 0)) fail(back, "اكتب اسم الأصل وكلفة الشراء.");
  if (row.salvage > row.cost) fail(back, "القيمة بنهاية العمر ما تصير أكبر من الكلفة.");
  if (id) {
    const { error } = await db.from("assets").update({ ...row, status: str(form, "status") ?? "active", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) fail(back, dbError(error));
  } else {
    const { data, error } = await db.from("assets").insert(row).select("id").single();
    if (error) fail(back, dbError(error));
    revalidatePath("/assets");
    redirect(`/assets/${data.id}?ok=` + encodeURIComponent("انضاف الأصل."));
  }
  revalidatePath("/assets");
  redirect(back + "?ok=" + encodeURIComponent("انحفظ."));
}

// بيع أو شطب: الاندثار يوقف من شهر البيع
export async function disposeAsset(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/assets/${id}`;
  const status = str(form, "status") === "sold" ? "sold" : "disposed";
  const { error } = await db
    .from("assets")
    .update({ status, disposed_on: str(form, "disposed_on") ?? new Date().toISOString().slice(0, 10), disposal_value: numOrNull(form, "disposal_value"), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail(back, dbError(error));
  revalidatePath("/assets");
  redirect(back + "?ok=" + encodeURIComponent(status === "sold" ? "انسجل البيع." : "انشطب الأصل."));
}

export async function restoreAsset(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { error } = await db.from("assets").update({ status: "active", disposed_on: null, disposal_value: null }).eq("id", id);
  if (error) fail(`/assets/${id}`, dbError(error));
  revalidatePath("/assets");
  redirect(`/assets/${id}`);
}

export async function deleteAsset(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  if (form.get("confirm") !== "yes") fail(`/assets/${id}`, "علّم مربع التأكيد قبل الحذف.");
  await db.from("purchase_lines").update({ asset_id: null }).eq("asset_id", id);
  const { error } = await db.from("assets").delete().eq("id", id);
  if (error) fail(`/assets/${id}`, dbError(error));
  revalidatePath("/assets");
  redirect("/assets?ok=" + encodeURIComponent("انحذف الأصل."));
}

// بند بفاتورة شراء (مو مادة مخزن) يصير أصل بضغطة
export async function assetFromLine(form: FormData) {
  const db = await supabase();
  const lineId = str(form, "line_id")!;
  const { data: l } = await db.from("purchase_lines").select("id, description, qty, unit_price, asset_id, material_id, invoice:purchase_invoices(id, day, currency, supplier_id)").eq("id", lineId).maybeSingle();
  const inv = l?.invoice as unknown as { id: string; day: string; currency: string; supplier_id: string } | null;
  const back = inv ? `/purchases/invoices/${inv.id}` : "/purchases/invoices";
  if (!l || !inv) fail(back, "البند غير موجود.");
  if (l.asset_id) redirect(`/assets/${l.asset_id}`);
  if (l.material_id) fail(back, "هذا البند مادة مخزن، مو أصل.");
  const { data: a, error } = await db
    .from("assets")
    .insert({
      name: l.description,
      cost: Number(l.qty) * Number(l.unit_price),
      currency: inv.currency,
      purchase_day: inv.day,
      supplier_id: inv.supplier_id,
      purchase_invoice_id: inv.id,
      notes: Number(l.qty) !== 1 ? `الكمية ${l.qty}` : null,
    })
    .select("id")
    .single();
  if (error) fail(back, dbError(error));
  const { error: e2 } = await db.from("purchase_lines").update({ asset_id: a.id }).eq("id", l.id);
  if (e2) fail(back, dbError(e2));
  revalidatePath(back);
  revalidatePath("/assets");
  redirect(`/assets/${a.id}?ok=` + encodeURIComponent("صار أصل. حدد الصنف والعمر الإنتاجي والمسؤول عنه."));
}
