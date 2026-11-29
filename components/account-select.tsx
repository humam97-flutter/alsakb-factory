import { supabase } from "@/lib/supabase/server";

// اختيار الصندوق أو الحساب المصرفي. الفارغ = الصندوق الرئيسي لعملة الحركة
export async function AccountSelect({ name = "account_id", label = "الصندوق / الحساب", value }: { name?: string; label?: string; value?: string | null }) {
  const db = await supabase();
  const { data, error } = await db.from("money_accounts").select("id, name, currency, is_default").eq("active", true).order("is_default", { ascending: false }).order("name");
  if (error || !data || data.length <= 2) return null; // بس الصناديق الرئيسية: ما نحتاج نسأل
  return (
    <label>
      {label}
      <select name={name} defaultValue={value ?? ""}>
        <option value="">الصندوق الرئيسي</option>
        {data.filter((a) => !a.is_default).map((a) => (
          <option key={a.id} value={a.id}>{`${a.name} (${a.currency === "USD" ? "دولار" : "دينار"})`}</option>
        ))}
      </select>
    </label>
  );
}
