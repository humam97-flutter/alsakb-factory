"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

export async function saveExpense(form: FormData) {
  const db = await supabase();
  const back = str(form, "back") ?? "/accounts/expenses";
  const amount = numOrNull(form, "amount");
  const category = str(form, "category");
  if (!amount || amount <= 0 || !category) fail(back, "اختر النوع واكتب المبلغ.");
  const { error } = await db.from("expenses").insert({
    day: str(form, "day") ?? undefined,
    category,
    amount,
    currency: str(form, "currency") ?? "IQD",
    method: str(form, "method") ?? "cash",
    account_id: str(form, "account_id"),
    note: str(form, "note"),
  });
  if (error) fail(back, dbError(error));
  revalidatePath(back);
  redirect(back + (back.includes("?") ? "&" : "?") + "ok=" + encodeURIComponent("انسجل المصروف."));
}

export async function deleteExpense(form: FormData) {
  const db = await supabase();
  const back = str(form, "back") ?? "/accounts/expenses";
  const { error } = await db.from("expenses").delete().eq("id", str(form, "id")!);
  if (error) fail(back, dbError(error));
  revalidatePath(back);
}

export async function saveCashEntry(form: FormData) {
  const db = await supabase();
  const back = "/accounts/cash";
  const kind = str(form, "kind") ?? "deposit";
  const amount = numOrNull(form, "amount");
  const currency = str(form, "currency") ?? "IQD";
  const day = str(form, "day") ?? undefined;
  const note = str(form, "note");
  if (!amount || amount <= 0) fail(back, "اكتب المبلغ.");
  if (kind === "exchange") {
    // تصريف: يطلع مبلغ من عملة ويدخل مقابله بالعملة الثانية
    const got = numOrNull(form, "got");
    if (!got || got <= 0) fail(back, "اكتب المبلغ اللي استلمته بالعملة الثانية.");
    const other = currency === "USD" ? "IQD" : "USD";
    const pair = crypto.randomUUID();
    const { error } = await db.from("cash_entries").insert([
      { kind, amount: -amount, currency, pair_id: pair, day, note },
      { kind, amount: got, currency: other, pair_id: pair, day, note },
    ]);
    if (error) fail(back, dbError(error));
  } else {
    const { error } = await db.from("cash_entries").insert({ kind, amount: kind === "withdraw" ? -amount : amount, currency, day, note, account_id: str(form, "account_id") });
    if (error) fail(back, dbError(error));
  }
  revalidatePath(back);
  redirect(back + "?ok=" + encodeURIComponent("انسجلت الحركة."));
}

export async function deleteCashEntry(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { data: e } = await db.from("cash_entries").select("pair_id").eq("id", id).maybeSingle();
  const { error } = e?.pair_id
    ? await db.from("cash_entries").delete().eq("pair_id", e.pair_id)
    : await db.from("cash_entries").delete().eq("id", id);
  if (error) fail("/accounts/cash", dbError(error));
  revalidatePath("/accounts/cash");
}

// ---------- الصناديق والحسابات المصرفية ----------
export async function saveAccount(form: FormData) {
  const db = await supabase();
  const back = "/accounts/banks";
  const name = str(form, "name");
  const currency = str(form, "currency") ?? "IQD";
  if (!name) fail(back, "اكتب اسم الصندوق أو الحساب.");
  const { data, error } = await db
    .from("money_accounts")
    .insert({ name, kind: str(form, "kind") ?? "cash", currency, bank: str(form, "bank"), account_no: str(form, "account_no"), notes: str(form, "notes") })
    .select("id")
    .single();
  if (error) fail(back, dbError(error));
  const opening = numOrNull(form, "opening");
  if (opening) {
    const { error: e2 } = await db.from("cash_entries").insert({ kind: "opening", amount: opening, currency, account_id: data.id, note: name });
    if (e2) fail(back, dbError(e2));
  }
  revalidatePath(back);
  redirect(back + "?ok=" + encodeURIComponent("انضاف الحساب."));
}

export async function toggleAccount(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("money_accounts").update({ active: form.get("active") === "1" }).eq("id", str(form, "id")!).eq("is_default", false);
  if (error) fail("/accounts/banks", dbError(error));
  revalidatePath("/accounts/banks");
}

// تحويل بين صندوقين أو حسابين (حتى لو بعملتين: يصير تحويل ويا تصريف)
export async function saveTransfer(form: FormData) {
  const db = await supabase();
  const back = "/accounts/banks";
  const from = str(form, "from"), to = str(form, "to");
  const amount = numOrNull(form, "amount");
  if (!from || !to || from === to) fail(back, "اختر حسابين مختلفين.");
  if (!amount || amount <= 0) fail(back, "اكتب المبلغ.");
  const { data: accts } = await db.from("money_accounts").select("id, name, currency").in("id", [from, to]);
  const a = accts?.find((x) => x.id === from), b = accts?.find((x) => x.id === to);
  if (!a || !b) fail(back, "الحساب غير موجود.");
  const got = a.currency === b.currency ? amount : numOrNull(form, "got");
  if (!got || got <= 0) fail(back, "العملتين مختلفات: اكتب شكد وصل للحساب الثاني.");
  const pair = crypto.randomUUID();
  const day = str(form, "day") ?? undefined;
  const note = str(form, "note");
  const { error } = await db.from("cash_entries").insert([
    { kind: "transfer", amount: -amount, currency: a.currency, account_id: a.id, pair_id: pair, day, note: `إلى ${b.name}${note ? " · " + note : ""}` },
    { kind: "transfer", amount: got, currency: b.currency, account_id: b.id, pair_id: pair, day, note: `من ${a.name}${note ? " · " + note : ""}` },
  ]);
  if (error) fail(back, dbError(error));
  revalidatePath(back);
  redirect(back + "?ok=" + encodeURIComponent("انسجل التحويل."));
}

// ---------- الصكوك ----------
export async function saveCheque(form: FormData) {
  const db = await supabase();
  const back = "/accounts/cheques";
  const direction = str(form, "direction") === "out" ? "out" : "in";
  const amount = numOrNull(form, "amount");
  const no = str(form, "no");
  const due = str(form, "due_date");
  const party = direction === "in" ? str(form, "customer_id") : str(form, "supplier_id");
  if (!no || !amount || amount <= 0 || !due) fail(back, "اكتب رقم الصك والمبلغ وتاريخ الاستحقاق.");
  if (!party) fail(back, direction === "in" ? "اختر الزبون." : "اختر المورد.");
  const { error } = await db.from("cheques").insert({
    direction, no, amount, due_date: due,
    bank: str(form, "bank"),
    currency: str(form, "currency") ?? "IQD",
    issue_day: str(form, "issue_day") ?? undefined,
    customer_id: direction === "in" ? party : null,
    supplier_id: direction === "out" ? party : null,
    account_id: str(form, "account_id"),
    note: str(form, "note"),
  });
  if (error) fail(back, dbError(error));
  revalidatePath(back);
  redirect(back + "?ok=" + encodeURIComponent("انسجل الصك."));
}

// الصك لما ينصرف يتحول لقبض أو تسديد، ولو رجع من الصرف ينحذف القبض
export async function setChequeStatus(form: FormData) {
  const db = await supabase();
  const back = str(form, "back") ?? "/accounts/cheques";
  const id = str(form, "id")!;
  const status = str(form, "status")!;
  const { data: c } = await db.from("cheques").select("*").eq("id", id).maybeSingle();
  if (!c) fail(back, "الصك غير موجود.");
  const account_id = str(form, "account_id") ?? c.account_id;
  const patch: Record<string, unknown> = { status, account_id, updated_at: new Date().toISOString() };
  if (status === "cleared" && c.status !== "cleared") {
    const base = { day: str(form, "day") ?? undefined, amount: c.amount, currency: c.currency, method: "cheque", account_id, note: `صك رقم ${c.no}${c.bank ? " · " + c.bank : ""}` };
    if (c.direction === "in") {
      const { data, error } = await db.from("customer_payments").insert({ ...base, customer_id: c.customer_id, invoice_id: c.invoice_id }).select("id").single();
      if (error) fail(back, dbError(error));
      patch.customer_payment_id = data.id;
    } else {
      const { data, error } = await db.from("supplier_payments").insert({ ...base, supplier_id: c.supplier_id, invoice_id: c.purchase_invoice_id }).select("id").single();
      if (error) fail(back, dbError(error));
      patch.supplier_payment_id = data.id;
    }
  } else if (status !== "cleared" && c.status === "cleared") {
    if (c.customer_payment_id) await db.from("customer_payments").delete().eq("id", c.customer_payment_id);
    if (c.supplier_payment_id) await db.from("supplier_payments").delete().eq("id", c.supplier_payment_id);
    patch.customer_payment_id = null;
    patch.supplier_payment_id = null;
  }
  const { error } = await db.from("cheques").update(patch).eq("id", id);
  if (error) fail(back, dbError(error));
  revalidatePath(back);
  revalidatePath("/accounts/cash");
}

export async function deleteCheque(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("cheques").delete().eq("id", str(form, "id")!).neq("status", "cleared");
  if (error) fail("/accounts/cheques", dbError(error));
  revalidatePath("/accounts/cheques");
}
