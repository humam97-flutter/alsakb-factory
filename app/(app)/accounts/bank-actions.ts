"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

export type BankRow = { day: string; amount: number; description: string | null; ref: string | null; balance: number | null };

const back = (account: string | null) => "/accounts/reconcile" + (account ? `?account=${account}` : "");

// رفع سطور الكشف. السطر اللي مرفوع قبل (نفس اليوم والمبلغ والبيان والرقم) ما يتكرر
export async function importBankLines(account: string, rows: BankRow[]): Promise<{ added: number; skipped: number; error?: string }> {
  const db = await supabase();
  const clean = rows.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.day) && Number.isFinite(r.amount) && r.amount !== 0);
  if (!clean.length) return { added: 0, skipped: rows.length, error: "ماكو سطور صالحة (تاريخ ومبلغ)." };
  const days = clean.map((r) => r.day).sort();
  const { data: old, error: e1 } = await db.from("bank_lines").select("day, amount, description, ref").eq("account_id", account).gte("day", days[0]).lte("day", days[days.length - 1]).limit(5000);
  if (e1) return { added: 0, skipped: 0, error: dbError(e1) };
  const key = (r: { day: string; amount: number; description: string | null; ref: string | null }) => `${r.day}|${Number(r.amount).toFixed(2)}|${r.ref ?? ""}|${r.description ?? ""}`;
  const seen = new Set((old ?? []).map(key));
  const fresh = clean.filter((r) => {
    const k = key(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (fresh.length) {
    const { error } = await db.from("bank_lines").insert(fresh.map((r) => ({ account_id: account, day: r.day, amount: Math.round(r.amount * 100) / 100, description: r.description, ref: r.ref, balance: r.balance })));
    if (error) return { added: 0, skipped: 0, error: dbError(error) };
  }
  revalidatePath("/accounts/reconcile");
  return { added: fresh.length, skipped: rows.length - fresh.length };
}

// اعتماد المطابقات المختارة: كل قيمة «سطر الكشف|نوع الحركة|رقمها»
export async function confirmMatches(form: FormData) {
  const db = await supabase();
  const account = str(form, "account");
  const pairs = form.getAll("pair").map(String).map((p) => p.split("|"));
  if (!pairs.length) fail(back(account), "اختر مطابقة وحدة على الأقل.");
  const now = new Date().toISOString();
  for (const [id, source, mid] of pairs) {
    const { error } = await db.from("bank_lines").update({ matched_source: source, matched_id: mid, matched_at: now }).eq("id", id).is("matched_source", null);
    if (error) fail(back(account), dbError(error));
  }
  revalidatePath("/accounts/reconcile");
  redirect(back(account) + (account ? "&" : "?") + "ok=" + encodeURIComponent(`انطابق ${pairs.length} سطر.`));
}

// سطر بالكشف ما إله حركة: عمولة أو رسوم مصرفية تنسجل مصروف من نفس الحساب وتنربط بيه
export async function bankExpense(form: FormData) {
  const db = await supabase();
  const account = str(form, "account");
  const { data: l } = await db.from("bank_lines").select("*, acct:money_accounts(currency)").eq("id", str(form, "id")!).maybeSingle();
  if (!l || Number(l.amount) >= 0) fail(back(account), "السطر غير موجود أو مو مبلغ طالع.");
  const { data: e, error } = await db
    .from("expenses")
    .insert({ day: l.day, category: str(form, "category") ?? "عمولات مصرفية", amount: -Number(l.amount), currency: (l.acct as unknown as { currency: string }).currency, method: "transfer", account_id: l.account_id, note: l.description ?? l.ref })
    .select("id")
    .single();
  if (error) fail(back(account), dbError(error));
  await db.from("bank_lines").update({ matched_source: "expense", matched_id: e.id, matched_at: new Date().toISOString() }).eq("id", l.id);
  revalidatePath("/accounts/reconcile");
  redirect(back(account) + (account ? "&" : "?") + "ok=" + encodeURIComponent("انسجل مصروف وانطابق."));
}

export async function ignoreBankLine(form: FormData) {
  const db = await supabase();
  const account = str(form, "account");
  const { error } = await db.from("bank_lines").update({ matched_source: "ignored", matched_id: null, matched_at: new Date().toISOString() }).eq("id", str(form, "id")!);
  if (error) fail(back(account), dbError(error));
  revalidatePath("/accounts/reconcile");
}

export async function unmatchBankLine(form: FormData) {
  const db = await supabase();
  const account = str(form, "account");
  const { error } = await db.from("bank_lines").update({ matched_source: null, matched_id: null, matched_at: null }).eq("id", str(form, "id")!);
  if (error) fail(back(account), dbError(error));
  revalidatePath("/accounts/reconcile");
}

export async function deleteBankLine(form: FormData) {
  const db = await supabase();
  const account = str(form, "account");
  const { error } = await db.from("bank_lines").delete().eq("id", str(form, "id")!);
  if (error) fail(back(account), dbError(error));
  revalidatePath("/accounts/reconcile");
}
