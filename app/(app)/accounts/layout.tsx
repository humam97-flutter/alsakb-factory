import { Nav } from "@/components/nav";
import { can, requireRole } from "@/lib/auth";

export default async function AccountsLayout({ children }: { children: React.ReactNode }) {
  await requireRole(can.finance);
  return (
    <>
      <div className="subnav noprint">
        <Nav
          items={[
            { href: "/accounts", label: "كل الحسابات" },
            { href: "/accounts/cash", label: "الصندوق" },
            { href: "/accounts/expenses", label: "المصاريف" },
            { href: "/accounts/reconcile", label: "مطابقة المصرف" },
            { href: "/accounts/report", label: "التقرير الشهري" },
            { href: "/accounts/ledger", label: "الميزان والقوائم" },
            { href: "/accounts/jobs", label: "كلفة الأوامر" },
          ]}
        />
      </div>
      {children}
    </>
  );
}
