"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dbError, fail, str } from "@/lib/form";
import { supabase } from "@/lib/supabase/server";

// احتساب الضمان لشهر: حصة العامل تنسجل خصم براتبه، وحصة المعمل مصروف بالقيود
export async function runSocialSecurity(form: FormData) {
  const db = await supabase();
  const month = str(form, "month") ?? "";
  const back = `/payroll/social-security?month=${month}`;
  if (!/^\d{4}-\d{2}$/.test(month)) fail(back, "اختر الشهر.");
  const { data, error } = await db.rpc("run_social_security", { p_month: `${month}-01` });
  if (error) fail(back, dbError(error));
  revalidatePath("/payroll");
  redirect(back + "&ok=" + encodeURIComponent(`انحسب الضمان لـ ${data ?? 0} عامل وانخصمت حصتهم من رواتب الشهر.`));
}

export async function saveSsRates(form: FormData) {
  const db = await supabase();
  const month = str(form, "month") ?? "";
  const back = `/payroll/social-security?month=${month}`;
  const emp = Number(str(form, "ss_employee_pct")), empr = Number(str(form, "ss_employer_pct"));
  if (!(emp >= 0 && emp < 50 && empr >= 0 && empr < 50)) fail(back, "النسب غير صحيحة.");
  const { error } = await db.from("settings").update({ ss_employee_pct: emp, ss_employer_pct: empr }).eq("id", 1);
  if (error) fail(back, dbError(error));
  revalidatePath("/payroll/social-security");
  redirect(back + "&ok=" + encodeURIComponent("انحفظت النسب."));
}
