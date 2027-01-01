"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { dbError, fail, numOr0, numOrNull, str } from "@/lib/form";
import { ASSET_LIFE, PURCHASE_KIND, REQUEST_STATUS, STOCK_PURCHASE } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

// ---------- الموردين ----------
export async function saveSupplier(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/purchases/suppliers/${id}?edit=1` : "/purchases/suppliers/new";
  const name = str(form, "name");
  if (!name) fail(back, "اكتب اسم المورد.");
  const row = {
    name,
    phone: str(form, "phone"),
    address: str(form, "address"),
    supplies: str(form, "supplies"),
    notes: str(form, "notes"),
    active: str(form, "active") !== "no",
  };
  const res = id
    ? await db.from("suppliers").update(row).eq("id", id).select("id").single()
    : await db.from("suppliers").insert(row).select("id").single();
  if (res.error) fail(back, dbError(res.error));
  revalidatePath("/purchases/suppliers");
  redirect(`/purchases/suppliers/${res.data.id}`);
}

// ---------- طلبات الشراء ----------
export async function saveRequest(form: FormData) {
  const db = await supabase();
  const back = "/purchases/requests";
  const material_id = str(form, "material_id");
  let description = str(form, "description");
  if (!description && material_id) {
    const { data: m } = await db.from("materials").select("name, spec").eq("id", material_id).single();
    description = m ? [m.name, m.spec].filter(Boolean).join(" ") : null;
  }
  if (!description) fail(back, "اختر المادة أو اكتب شنو تحتاج.");
  const kind = PURCHASE_KIND[str(form, "kind") ?? ""] ? str(form, "kind")! : "materials";
  const { error } = await db.from("purchase_requests").insert({
    kind,
    order_id: kind === "order" ? str(form, "order_id") : null,
    material_id: STOCK_PURCHASE.includes(kind) ? material_id : null,
    description,
    qty: numOrNull(form, "qty"),
    unit: str(form, "unit"),
    needed_by: str(form, "needed_by"),
    supplier_id: str(form, "supplier_id"),
    note: str(form, "note"),
  });
  if (error) fail(back, dbError(error));
  revalidatePath(back);
  revalidatePath("/", "layout");
  redirect(back + "?ok=" + encodeURIComponent("انرفع الطلب."));
}

export async function setRequestStatus(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const status = str(form, "status");
  const b = str(form, "back");
  const back = b && b.startsWith("/purchases/requests") ? b : "/purchases/requests";
  if (!id || !status || !REQUEST_STATUS[status]) fail(back, "ما وصلت الحالة، حدّث الصفحة وجرب مرة ثانية.");
  const { error } = await db.from("purchase_requests").update({ status }).eq("id", id);
  if (error) fail(back, dbError(error));
  revalidatePath("/purchases/requests");
  revalidatePath("/", "layout");
  redirect(back + (back.includes("?") ? "&" : "?") + "ok=" + encodeURIComponent(`صارت الحالة: ${REQUEST_STATUS[status].label}`));
}

export async function deleteRequest(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("purchase_requests").delete().eq("id", str(form, "id")!);
  if (error) fail("/purchases/requests", dbError(error));
  revalidatePath("/purchases/requests");
  revalidatePath("/", "layout");
  if (str(form, "back")) redirect("/purchases/requests?ok=" + encodeURIComponent("انحذف الطلب."));
}

// ---------- فواتير الشراء ----------
export async function savePurchase(form: FormData) {
  const db = await supabase();
  const id = str(form, "id");
  const back = id ? `/purchases/invoices/${id}?edit=1` : "/purchases/invoices/new";
  let supplier_id = str(form, "supplier_id");
  const newName = str(form, "new_supplier");
  if (!supplier_id && newName) {
    const { data: s, error } = await db.from("suppliers").insert({ name: newName, phone: str(form, "new_phone") }).select("id").single();
    if (error) fail(back, dbError(error));
    supplier_id = s.id;
  }
  if (!supplier_id) fail(back, "اختر المورد أو اكتب اسم مورد جديد.");
  const kind = PURCHASE_KIND[str(form, "kind") ?? ""] ? str(form, "kind")! : "materials";
  const order_id = kind === "order" ? str(form, "order_id") : null;
  if (kind === "order" && !order_id) fail(back, "الشراء المباشر لازم تختار أمر العمل اللي ينشترى إله.");
  if (id && !STOCK_PURCHASE.includes(kind)) {
    const { data: old } = await db.from("purchase_invoices").select("received_at").eq("id", id).single();
    if (old?.received_at) fail(back, "مواد هذه الفاتورة دخلت المخزن، ما يتغير نوعها.");
  }
  const row = {
    kind,
    order_id,
    supplier_id,
    supplier_ref: str(form, "supplier_ref"),
    day: str(form, "day") ?? undefined,
    due_date: str(form, "due_date"),
    currency: str(form, "currency") ?? "IQD",
    discount: numOr0(form, "discount"),
    notes: str(form, "notes"),
  };
  const res = id
    ? await db.from("purchase_invoices").update(row).eq("id", id).select("id").single()
    : await db.from("purchase_invoices").insert(row).select("id").single();
  if (res.error) fail(back, dbError(res.error));
  revalidatePath("/purchases/invoices");
  redirect(`/purchases/invoices/${res.data.id}`);
}

export async function addPurchaseLine(form: FormData) {
  const db = await supabase();
  const invoiceId = str(form, "invoice_id")!;
  const back = `/purchases/invoices/${invoiceId}`;
  const { data: inv } = await db.from("purchase_invoices").select("kind, day, currency, supplier_id, received_at").eq("id", invoiceId).single();
  if (!inv) fail("/purchases/invoices", "الفاتورة غير موجودة.");
  let material_id = STOCK_PURCHASE.includes(inv.kind) ? str(form, "material_id") : null;
  let description = str(form, "description");
  let unit = str(form, "unit");
  // مادة جديدة مو موجودة بالمخزن: نعرّفها هنا ونربط البند بيها
  const newName = STOCK_PURCHASE.includes(inv.kind) ? str(form, "new_name") : null;
  if (newName) {
    if (inv.received_at) fail(back, "المواد مستلمة. أضف مادة بفاتورة جديدة حتى يبقى المخزن صحيح.");
    const spec = str(form, "new_spec");
    let q = db.from("materials").select("id").eq("name", newName);
    q = spec ? q.eq("spec", spec) : q.is("spec", null);
    const { data: same } = await q.limit(1).maybeSingle();
    if (same) {
      material_id = same.id;
    } else {
      const { data: m, error: em } = await db
        .from("materials")
        .insert({
          name: newName,
          kind: str(form, "new_kind"),
          grade: str(form, "new_grade"),
          spec,
          unit: str(form, "new_unit") ?? "قطعة",
          unit_price: numOr0(form, "unit_price"),
          currency: inv.currency ?? "IQD",
          ...(str(form, "new_store_id") ? { store_id: str(form, "new_store_id") } : {}),
        })
        .select("id")
        .single();
      if (em) fail(back, dbError(em));
      material_id = m.id;
    }
    revalidatePath("/stock");
  }
  if (material_id) {
    const { data: m } = await db.from("materials").select("name, spec, unit").eq("id", material_id).single();
    if (m) {
      description = description ?? [m.name, m.spec].filter(Boolean).join(" ");
      unit = m.unit;
    }
  }
  if (!description) fail(back, "اختر المادة أو اكتب وصف البند.");
  if (inv.received_at && material_id) fail(back, "المواد مستلمة. أضف مادة بفاتورة جديدة حتى يبقى المخزن صحيح.");
  const { count } = await db.from("purchase_lines").select("id", { count: "exact", head: true }).eq("invoice_id", invoiceId);
  const qty = numOrNull(form, "qty") ?? 1;
  const unit_price = numOr0(form, "unit_price");
  const { data: line, error } = await db
    .from("purchase_lines")
    .insert({ invoice_id: invoiceId, position: (count ?? 0) + 1, material_id, description, qty, unit, unit_price })
    .select("id")
    .single();
  if (error) fail(back, dbError(error));
  // فاتورة أصول: كل بند يصير أصل مباشرة
  if (inv.kind === "assets") {
    const cat = str(form, "category") ?? "equipment";
    const { data: a, error: e1 } = await db
      .from("assets")
      .insert({
        name: description,
        category: cat,
        cost: qty * unit_price,
        currency: inv.currency,
        purchase_day: inv.day,
        supplier_id: inv.supplier_id,
        purchase_invoice_id: invoiceId,
        life_years: numOrNull(form, "life_years") ?? ASSET_LIFE[cat] ?? 5,
        notes: qty !== 1 ? `الكمية ${qty}` : null,
      })
      .select("id")
      .single();
    if (e1) fail(back, dbError(e1));
    await db.from("purchase_lines").update({ asset_id: a.id }).eq("id", line.id);
    revalidatePath("/assets");
  }
  revalidatePath(back);
}

export async function deletePurchaseLine(form: FormData) {
  const db = await supabase();
  const invoiceId = str(form, "invoice_id")!;
  const back = `/purchases/invoices/${invoiceId}`;
  const { data: inv } = await db.from("purchase_invoices").select("received_at").eq("id", invoiceId).single();
  const { data: line } = await db.from("purchase_lines").select("material_id, asset_id").eq("id", str(form, "id")!).single();
  if (inv?.received_at && line?.material_id) fail(back, "المواد مستلمة للمخزن، ما ينحذف بندها. احذف الفاتورة كلها إذا كانت غلط.");
  const { error } = await db.from("purchase_lines").delete().eq("id", str(form, "id")!);
  if (error) fail(back, dbError(error));
  // الأصل اللي انخلق من هذا البند ينحذف وياه
  if (line?.asset_id) {
    await db.from("assets").delete().eq("id", line.asset_id).eq("purchase_invoice_id", invoiceId);
    revalidatePath("/assets");
  }
  revalidatePath(back);
}

export async function receivePurchase(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/purchases/invoices/${id}`;
  const { data, error } = await db.rpc("receive_purchase", { p_invoice: id });
  if (error) fail(back, error.message);
  revalidatePath("/stock");
  revalidatePath(back);
  redirect(back + "?ok=" + encodeURIComponent(`دخلت ${data} مادة للمخزن، والسعر اتحدّث.`));
}

export async function deletePurchase(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/purchases/invoices/${id}`;
  if (str(form, "confirm") !== "yes") fail(back, "أشّر على التأكيد قبل الحذف.");
  const { count } = await db.from("supplier_payments").select("id", { count: "exact", head: true }).eq("invoice_id", id);
  if (count) fail(back, "على الفاتورة تسديدات. احذفها أول.");
  const { data: assetLines } = await db.from("purchase_lines").select("asset_id").eq("invoice_id", id).not("asset_id", "is", null);
  // حذف الفاتورة يحذف حركات استلامها، فترجع كميات المخزن
  const { error } = await db.from("purchase_invoices").delete().eq("id", id);
  if (error) fail(back, dbError(error));
  // والأصول اللي انخلقت من بنودها
  const assetIds = (assetLines ?? []).map((l) => l.asset_id as string);
  if (assetIds.length) {
    await db.from("assets").delete().in("id", assetIds);
    revalidatePath("/assets");
  }
  revalidatePath("/purchases/invoices");
  revalidatePath("/stock");
  redirect("/purchases/invoices");
}

// ---------- تسديد الموردين ----------
export async function saveSupplierPayment(form: FormData) {
  await getMe();
  const db = await supabase();
  const back = str(form, "back") ?? "/purchases/payments";
  const supplier_id = str(form, "supplier_id");
  const amount = numOrNull(form, "amount");
  if (!supplier_id || !amount || amount <= 0) fail(back, "اختر المورد واكتب المبلغ.");
  const { error } = await db.from("supplier_payments").insert({
    supplier_id,
    invoice_id: str(form, "invoice_id"),
    day: str(form, "day") ?? undefined,
    amount,
    currency: str(form, "currency") ?? "IQD",
    method: str(form, "method") ?? "cash",
    account_id: str(form, "account_id"),
    note: str(form, "note"),
  });
  if (error) fail(back, dbError(error));
  revalidatePath(back);
  redirect(back + (back.includes("?") ? "&" : "?") + "ok=" + encodeURIComponent("انسجل التسديد."));
}

export async function deleteSupplierPayment(form: FormData) {
  const db = await supabase();
  const back = str(form, "back") ?? "/purchases/payments";
  const { error } = await db.from("supplier_payments").delete().eq("id", str(form, "id")!);
  if (error) fail(back, dbError(error));
  revalidatePath(back);
}
