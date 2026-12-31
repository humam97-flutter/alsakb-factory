import { Nav } from "@/components/nav";
import { getAccess, getMe } from "@/lib/auth";
import { navBadges, type NavBadges } from "@/lib/badges";
import { supabase } from "@/lib/supabase/server";

export default async function StockLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const badges = await navBadges(await supabase(), me.role, await getAccess()).catch((): NavBadges => ({}));
  return (
    <>
      <div className="subnav noprint">
        <Nav
          badges={{ "/stock/requests": badges["/stock/requests"] }}
          items={[
            { href: "/stock", label: "المواد" },
            { href: "/stock/requests", label: "طلبات المواد" },
            { href: "/stock/vouchers", label: "السندات" },
            { href: "/stock/count", label: "الجرد" },
            { href: "/stock/report", label: "القيمة والنواقص" },
            { href: "/stock/reorder", label: "إعادة الطلب" },
          ]}
        />
      </div>
      {children}
    </>
  );
}
