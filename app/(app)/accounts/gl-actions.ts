"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, numOrNull, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

const done = (path: string, msg: string): never => {
  revalidatePath(path);
  redirect(path + (path.includes("?") ? "&" : "?") + "ok=" + encodeURIComponent(msg));
};

// ---------- القيد اليدوي ----------
export async function saveJournal(form: FormData) {
  const db = await supabase();
  const back = "/accounts/journal/new";
  const memo = str(form, "memo");
  if (!memo) fail(back, "اكتب بيان القيد.");
  const lines: Record<string, string>[] = [];
  for (let i = 0; i < 12; i++) {
    const account = str(form, `account_${i}`);
    const debit = numOrNull(form, `debit_${i}`) ?? 0;
    const credit = numOrNull(form, `credit_${i}`) ?? 0;
    if (!account && !debit && !credit) continue;
    if (!account) fail(back, `اختر الحساب بالسطر ${i + 1}.`);
    if ((debit > 0) === (credit > 0) || debit < 0 || credit < 0) fail(back, `السطر ${i + 1}: اكتب مبلغ مدين أو دائن (واحد بس).`);
    lines.push({ account, debit: String(debit), credit: String(credit), currency: str(form, `currency_${i}`) ?? "IQD", party: str(form, `party_${i}`) ?? "", note: "" });
  }
  if (lines.length < 2) fail(back, "القيد يحتاج سطرين على الأقل.");
  for (const cur of ["IQD", "USD"]) {
    const d = lines.filter((l) => l.currency === cur).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0);
    if (Math.abs(d) > 0.004) fail(back, `القيد مو متوازن بـ${cur === "IQD" ? "الدينار" : "الدولار"}: الفرق ${d.toLocaleString("en-US")}.`);
  }
  const { error } = await db.rpc("post_journal", { p_day: str(form, "day"), p_memo: memo, p_lines: lines });
  if (error) fail(back, dbError(error));
  done("/accounts/journal", "انسجل القيد.");
}

export async function deleteJournal(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("journal_entries").delete().eq("id", str(form, "id")!);
  if (error) fail("/accounts/journal", dbError(error));
  done("/accounts/journal", "انحذف القيد.");
}

// ---------- دليل الحسابات ----------
export async function saveGlAccount(form: FormData) {
  const db = await supabase();
  const back = "/accounts/chart";
  const parent = str(form, "parent");
  const code = str(form, "code");
  const name = str(form, "name");
  if (!parent || !code || !name) fail(back, "اختر الحساب الرئيسي واكتب الرمز والاسم.");
  if (!/^\d+$/.test(code) || !code.startsWith(parent) || code === parent) fail(back, `رمز الحساب الفرعي لازم يبدي بـ ${parent} ويكون أطول منه (مثلاً ${parent}01).`);
  const { data: p } = await db.from("gl_accounts").select("kind").eq("code", parent).maybeSingle();
  if (!p) fail(back, "الحساب الرئيسي غير موجود.");
  const { error } = await db.from("gl_accounts").insert({ code, name, parent, kind: p.kind, monetary: form.get("monetary") === "on", notes: str(form, "notes") });
  if (error) fail(back, dbError(error));
  done(back, "انضاف الحساب.");
}

export async function toggleGlAccount(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("gl_accounts").update({ active: form.get("active") === "1" }).eq("code", str(form, "code")!);
  if (error) fail("/accounts/chart", dbError(error));
  done("/accounts/chart", "انحفظ.");
}

// ---------- سعر الصرف ----------
export async function saveRate(form: FormData) {
  const db = await supabase();
  const back = "/accounts/fx";
  const day = str(form, "day");
  const rate = numOrNull(form, "rate");
  if (!day || !rate || rate <= 0) fail(back, "اكتب التاريخ والسعر.");
  const { error } = await db.from("usd_rates").upsert({ day, rate, note: str(form, "note") });
  if (error) fail(back, dbError(error));
  done(back, "انحفظ السعر.");
}

export async function deleteRate(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("usd_rates").delete().eq("day", str(form, "day")!);
  if (error) fail("/accounts/fx", dbError(error));
  done("/accounts/fx", "انحذف السعر.");
}

// ---------- الاستقطاعات ----------
export async function releaseRetention(form: FormData) {
  const db = await supabase();
  const back = "/accounts/deductions";
  const ids = form.getAll("id").map(String).filter(Boolean);
  if (!ids.length) fail(back, "اختر التأمينات اللي انطلقت.");
  const { error } = await db
    .from("payment_deductions")
    .update({ released_on: str(form, "day"), release_account_id: str(form, "account_id") })
    .in("id", ids)
    .eq("kind", "retention")
    .is("released_on", null);
  if (error) fail(back, dbError(error));
  done(back, "انسجل إطلاق التأمينات ودخلت للصندوق.");
}

export async function undoRelease(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("payment_deductions").update({ released_on: null, release_account_id: null }).eq("id", str(form, "id")!);
  if (error) fail("/accounts/deductions", dbError(error));
  done("/accounts/deductions", "انلغى الإطلاق.");
}

export async function saveDeduction(form: FormData) {
  const db = await supabase();
  const back = "/accounts/deductions";
  const customer_id = str(form, "customer_id");
  const amount = numOrNull(form, "amount");
  const kind = str(form, "kind") ?? "tax";
  if (!customer_id || !amount || amount <= 0) fail(back, "اختر الزبون واكتب المبلغ.");
  const { error } = await db.from("payment_deductions").insert({
    customer_id, amount, kind, currency: str(form, "currency") ?? "IQD", day: str(form, "day") ?? undefined,
    invoice_id: str(form, "invoice_id"), note: str(form, "note"),
  });
  if (error) fail(back, dbError(error));
  done(back, "انسجل الاستقطاع.");
}

export async function deleteDeduction(form: FormData) {
  const db = await supabase();
  const { error } = await db.from("payment_deductions").delete().eq("id", str(form, "id")!);
  if (error) fail("/accounts/deductions", dbError(error));
  done("/accounts/deductions", "انحذف الاستقطاع.");
}
