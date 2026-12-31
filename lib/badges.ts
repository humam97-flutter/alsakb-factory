import type { Access } from "./perms";
import { can, type Role } from "./perms";
import type { supabase } from "./supabase/server";

type Db = Awaited<ReturnType<typeof supabase>>;
// رقم جنب القسم بالقائمة: شغلات مفتوحة تنتظر هذا المستخدم، وتبقى لحد ما تخلص
export type NavBadges = Record<string, { n: number; tone: "warn" | "bad"; title: string }>;

const head = { count: "exact" as const, head: true };

export async function navBadges(db: Db, role: Role, access: Pick<Access, "keys">): Promise<NavBadges> {
  const out: NavBadges = {};
  const fin = can.finance(role) && access.keys.has("purchases");
  const keeper = can.stock(role) && access.keys.has("stock");
  const [pend, appr, mat] = await Promise.all([
    fin ? db.from("purchase_requests").select("id", head).eq("status", "pending") : null,
    fin ? db.from("purchase_requests").select("id", head).eq("status", "approved") : null,
    keeper ? db.from("material_requests").select("id", head).eq("status", "pending") : null,
  ]);
  const p = pend?.count ?? 0, a = appr?.count ?? 0, m = mat?.count ?? 0;
  if (p + a > 0) {
    out["/purchases"] = {
      n: p + a,
      tone: p ? "bad" : "warn",
      title: [p && `${p} طلب شراء ينتظر الموافقة`, a && `${a} طلب موافق عليه وما انشترى`].filter(Boolean).join(" · "),
    };
    out["/purchases/requests"] = out["/purchases"];
  }
  if (m > 0) out["/stock"] = out["/stock/requests"] = { n: m, tone: "bad", title: `${m} طلب مواد ينتظر موافقتك` };
  return out;
}
