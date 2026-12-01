import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ME_HEADER, homeFor, legacyAccess, toAccess, type Access, type AccessRow, type Role } from "./perms";
import { supabase } from "./supabase/server";

export { can, type Role } from "./perms";
export type Me = { id: string; full_name: string; phone: string; role: Role };

// نتيجة my_access اللي مررها الـ middleware لهذا الطلب (بدون أي طلب لقاعدة البيانات)
const fromMiddleware = cache(async (): Promise<AccessRow | null> => {
  const raw = (await headers()).get(ME_HEADER);
  if (!raw) return null;
  try {
    const row = JSON.parse(decodeURIComponent(raw)) as AccessRow;
    return row.id && row.role ? row : null;
  } catch {
    return null;
  }
});

export const getMe = cache(async (): Promise<Me> => {
  const row = await fromMiddleware();
  if (row) return { id: row.id!, full_name: row.full_name ?? "", phone: row.phone ?? "", role: row.role };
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
  const row = await fromMiddleware();
  if (row) return toAccess(row);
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
