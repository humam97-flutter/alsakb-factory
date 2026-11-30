"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

const done = (back: string, msg: string): never => {
  revalidatePath(back.split("?")[0]);
  revalidatePath("/accounts/cash");
  redirect(back + (back.includes("?") ? "&" : "?") + "ok=" + encodeURIComponent(msg));
};

// ---------- الشركاء ----------
export async function savePartner(form: FormData) {
  const db = await supabase();
  const back = "/accounts/partners";
  const id = str(form, "id");
  const row = { name: str(form, "name"), share_pct: numOrNull(form, "share_pct"), phone: str(form, "phone"), notes: str(form, "notes") };
  if (!row.name) fail(back, "اكتب اسم الشريك.");
  const { error } = id ? await db.from("partners").update(row).eq("id", id) : await db.from("partners").insert(row);
  if (error) fail(back, dbError(error));
  done(back, "انحفظ الشريك.");
}

export async function savePartnerMove(form: FormData) {
  const db = await supabase();
  const back = "/accounts/partners";
  const amount = numOrNull(form, "amount");
  const partner_id = str(form, "partner_id");
  if (!partner_id || !amount || amount <= 0) fail(back, "اختار الشريك واكتب المبلغ.");
  const { error } = await db.from("partner_moves").insert({
    partner_id,
    kind: str(form, "kind") === "drawing" ? "drawing" : "capital",
    amount,
    currency: str(form, "currency") ?? "IQD",
    method: str(form, "method") ?? "cash",
    account_id: str(form, "account_id"),
    day: str(form, "day") ?? undefined,
    note: str(form, "note"),
  });
  if (error) fail(back, dbError(error));
  done(back, "انسجلت الحركة.");
}

export async function deletePartnerMove(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("partner_moves").delete().eq("id", str(form, "id")!);
  if (error) fail("/accounts/partners", dbError(error));
  done("/accounts/partners", "انحذفت الحركة.");
}

// ---------- العهد ----------
export async function saveCustody(form: FormData) {
  const db = await supabase();
  const back = "/accounts/custody";
  const amount = numOrNull(form, "amount");
  let person = str(form, "person");
  const worker_id = str(form, "worker_id");
  if (!person && worker_id) {
    const { data: w } = await db.from("workers").select("full_name").eq("id", worker_id).maybeSingle();
    person = w?.full_name ?? null;
  }
  if (!person || !amount || amount <= 0) fail(back, "اختار الشخص واكتب مبلغ العهدة.");
  const { data, error } = await db
    .from("custody")
    .insert({ person, worker_id, amount, currency: str(form, "currency") ?? "IQD", account_id: str(form, "account_id"), purpose: str(form, "purpose"), day: str(form, "day") ?? undefined })
    .select("id")
    .single();
  if (error) fail(back, dbError(error));
  done(`/accounts/custody/${data.id}`, "انسجلت العهدة وطلعت من الصندوق.");
}

export async function saveCustodyExpense(form: FormData) {
  const db = await supabase();
  const id = str(form, "custody_id")!;
  const back = `/accounts/custody/${id}`;
  const { data: c } = await db.from("custody").select("currency, status").eq("id", id).maybeSingle();
  if (!c) fail("/accounts/custody", "العهدة غير موجودة.");
  if (c.status !== "open") fail(back, "العهدة مسوّاة، ما تنضاف عليها مصاريف.");
  const amount = numOrNull(form, "amount");
  const category = str(form, "category");
  if (!amount || amount <= 0 || !category) fail(back, "اكتب النوع والمبلغ.");
  const { error } = await db.from("expenses").insert({ custody_id: id, category, amount, currency: c.currency, method: "cash", day: str(form, "day") ?? undefined, note: str(form, "note") });
  if (error) fail(back, dbError(error));
  revalidatePath("/accounts/expenses");
  done(back, "انسجل الوصل.");
}

export async function deleteCustodyExpense(form: FormData) {
  const db = await supabase();
  const back = `/accounts/custody/${str(form, "custody_id")}`;
  const { error } = await db.from("expenses").delete().eq("id", str(form, "id")!);
  if (error) fail(back, dbError(error));
  done(back, "انحذف الوصل.");
}

// تسوية: الباقي يرجع للصندوق (أو إذا صرف أكثر ننطيه الفرق)
export async function settleCustody(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const back = `/accounts/custody/${id}`;
  const { data: t } = await db.from("custody_totals").select("amount, spent").eq("custody_id", id).maybeSingle();
  if (!t) fail(back, "العهدة غير موجودة.");
  const returned = numOrNull(form, "returned") ?? Number(t.amount) - Number(t.spent);
  const { error } = await db.from("custody").update({ status: "settled", settled_on: str(form, "day") ?? new Date().toISOString().slice(0, 10), returned, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) fail(back, dbError(error));
  done(back, "انسوّت العهدة.");
}

export async function reopenCustody(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { error } = await db.from("custody").update({ status: "open", settled_on: null, returned: 0 }).eq("id", id);
  if (error) fail(`/accounts/custody/${id}`, dbError(error));
  done(`/accounts/custody/${id}`, "رجعت العهدة مفتوحة.");
}

export async function deleteCustody(form: FormData) {
  const db = await supabase();
  const id = str(form, "id")!;
  const { count } = await db.from("expenses").select("id", { count: "exact", head: true }).eq("custody_id", id);
  if (count) fail(`/accounts/custody/${id}`, "على العهدة وصولات. احذفها أول.");
  const { error } = await db.from("custody").delete().eq("id", id);
  if (error) fail(`/accounts/custody/${id}`, dbError(error));
  done("/accounts/custody", "انحذفت العهدة.");
}

// ---------- جرد الصندوق ----------
export async function saveCashCount(form: FormData) {
  const db = await supabase();
  const back = "/accounts/count";
  const account_id = str(form, "account_id")!;
  const counted = numOrNull(form, "counted");
  if (counted === null || counted < 0) fail(back, "اكتب النقد الموجود فعلاً.");
  const { data: a } = await db.from("account_balances").select("currency, balance").eq("id", account_id).maybeSingle();
  if (!a) fail(back, "الصندوق غير موجود.");
  const expected = Number(a.balance);
  const diff = Math.round((counted - expected) * 100) / 100;
  const { error } = await db.from("cash_counts").insert({ account_id, currency: a.currency, expected, counted, diff, note: str(form, "note"), day: str(form, "day") ?? undefined });
  if (error) fail(back, dbError(error));
  done(back, diff === 0 ? "الصندوق مطابق." : `انسجل ${diff > 0 ? "زيادة" : "نقص"} بالصندوق.`);
}

export async function deleteCashCount(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("cash_counts").delete().eq("id", str(form, "id")!);
  if (error) fail("/accounts/count", dbError(error));
  done("/accounts/count", "انحذف الجرد.");
}

// ---------- ميزانية المصاريف ----------
export async function saveBudget(form: FormData) {
  const db = await supabase();
  const back = str(form, "back") ?? "/accounts/expenses";
  const category = str(form, "category");
  const monthly = numOrNull(form, "monthly");
  const currency = str(form, "currency") ?? "IQD";
  if (!category) fail(back, "اختار نوع المصروف.");
  const { error } = !monthly
    ? await db.from("expense_budgets").delete().eq("category", category).eq("currency", currency)
    : await db.from("expense_budgets").upsert({ category, currency, monthly }, { onConflict: "category,currency" });
  if (error) fail(back, dbError(error));
  done(back, monthly ? "انحفظ السقف." : "انشال السقف.");
}

// ---------- قفل الشهر ----------
export async function setLock(form: FormData) {
  await getMe();
  const db = await supabase();
  const until = str(form, "until");
  const { error } = await db.rpc("set_period_lock", { p_until: until });
  if (error) fail("/accounts/close", error.message);
  done("/accounts/close", until ? `انقفلت الحسابات لحد ${until}.` : "انفتحت كل الأشهر.");
}
