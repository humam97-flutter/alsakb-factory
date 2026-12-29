import { Nav } from "@/components/nav";
import { can, getMe } from "@/lib/auth";

// تبويبات قسم الصيانة
export default async function MaintenanceLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const tabs = [
    { href: "/maintenance", label: "أوامر الصيانة" },
    { href: "/maintenance/plans", label: "الصيانة الدورية" },
    { href: "/maintenance/calendar", label: "التقويم" },
    ...(can.production(me.role) ? [{ href: "/maintenance/reports", label: "التقارير والمؤشرات" }] : []),
    { href: "/maintenance/quick", label: "بلاغ سريع" },
  ];
  return (
    <>
      <div className="subnav noprint"><Nav items={tabs} /></div>
      {children}
    </>
  );
}
