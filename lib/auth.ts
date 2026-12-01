import { redirect } from "next/navigation";
import { cache } from "react";
import { homeFor, legacyAccess, toAccess, type Access, type AccessRow, type Role } from "./perms";
import { supabase } from "./supabase/server";

export { can, type Role } from "./perms";
export type Me = { id: string; full_name: string; phone: string; role: Role };

export const getMe = cache(async (): Promise<Me> => {
  const db = await supabase();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data } = await db.from("profiles").select("id, full_name, phone, role, active").eq("id", user.id).single();
  if (!data || !data.active) redirect("/login?error=" + encodeURIComponent("حسابك غير مفعّل. راجع المدير."));
  return data as Me;
});


export async function requireRole(check: (r: Role) => boolean) {
  const me = await getMe();
  if (!check(me.role)) {
    const a = await getAccess();
    redirect(homeFor(a) + "?error=" + encodeURIComponent("ليس لديك صلاحية لهذه الصفحة."));
  }
  return me;
}

// الأقسام اللي يشوفها المستخدم الحالي، ومهامه فقط أو لا
export const getAccess = cache(async (): Promise<Access> => {
  const me = await getMe();
  const db = await supabase();
  const { data, error } = await db.rpc("my_access");
  // إذا ملف 0028 بعده ما انشغل نرجع للسلوك القديم
  if (error || !data) return legacyAccess(me.role);
  return toAccess(data as AccessRow);
});

export async function requirePerm(key: string) {
  const a = await getAccess();
  if (!a.keys.has(key)) redirect(homeFor(a) + "?error=" + encodeURIComponent("ليس لديك صلاحية لهذه الصفحة."));
  return a;
}

// رقم الهاتف هو اسم الدخول؛ Supabase يحتاج بريداً فنحوّله لعنوان داخلي
export function phoneToEmail(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^964/, "0");
  return `${digits}@users.alsakb.app`;
}
