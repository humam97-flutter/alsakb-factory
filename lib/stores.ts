import { cache } from "react";
import { supabase } from "./supabase/server";

export type Store = { id: string; name: string; kind: string; is_default: boolean };

// المخازن (الرئيسي للمواد الاستهلاكية، والأدوات والأصول). إذا قاعدة البيانات قديمة ترجع فارغة
export const getStores = cache(async (): Promise<Store[]> => {
  const db = await supabase();
  const { data, error } = await db.from("stores").select("id, name, kind, is_default").eq("active", true).order("is_default", { ascending: false }).order("name");
  return error ? [] : (data ?? []);
});
