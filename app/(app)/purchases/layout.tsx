import { Nav } from "@/components/nav";
import { can, getAccess, requireRole } from "@/lib/auth";
import { navBadges, type NavBadges } from "@/lib/badges";
import { supabase } from "@/lib/supabase/server";

export default async function PurchasesLayout({ children }: { children: React.ReactNode }) {
  const me = await requireRole(can.requests);
  const fin = can.finance(me.role);
  const badges = await navBadges(await supabase(), me.role, await getAccess()).catch((): NavBadges => ({}));
  return (
    <>
      <div className="subnav noprint">
        <Nav
          badges={{ "/purchases/requests": badges["/purchases/requests"] }}
          items={[
            ...(fin ? [{ href: "/purchases", label: "نظرة عامة" }] : []),
            { href: "/purchases/requests", label: "طلبات الشراء" },
            { href: "/purchases/suppliers", label: "الموردين" },
            { href: "/purchases/prices", label: "أسعار الحديد" },
            ...(fin
              ? [
                  { href: "/purchases/invoices", label: "فواتير الشراء" },
                  { href: "/purchases/payments", label: "تسديد الموردين" },
                ]
              : []),
          ]}
        />
      </div>
      {children}
    </>
  );
}
