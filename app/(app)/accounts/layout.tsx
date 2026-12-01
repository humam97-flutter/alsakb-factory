import { Nav } from "@/components/nav";
import { can, requireRole } from "@/lib/auth";

export default async function AccountsLayout({ children }: { children: React.ReactNode }) {
  await requireRole(can.finance);
  return (
    <>
      <div className="subnav noprint">
        <Nav
          items={[
            { href: "/accounts/report", label: "التقرير الشهري" },
            { href: "/accounts/ledger", label: "القيود والميزان" },
            { href: "/accounts/jobs", label: "كلفة الأوامر" },
            { href: "/accounts/cash", label: "الصندوق" },
            { href: "/accounts/banks", label: "الصناديق والمصارف" },
            { href: "/accounts/cheques", label: "الصكوك" },
            { href: "/accounts/aging", label: "أعمار الديون" },
            { href: "/accounts/expenses", label: "المصاريف" },
            { href: "/accounts/deductions", label: "الاستقطاعات" },
            { href: "/accounts/fx", label: "سعر الدولار" },
            { href: "/accounts/balance", label: "الميزانية" },
            { href: "/accounts/forecast", label: "التدفق النقدي" },
            { href: "/accounts/profit", label: "ربح الزباين" },
            { href: "/accounts/custody", label: "العهد" },
            { href: "/accounts/partners", label: "الشركاء" },
            { href: "/accounts/count", label: "جرد الصندوق" },
            { href: "/accounts/close", label: "قفل الشهر" },
          ]}
        />
      </div>
      {children}
    </>
  );
}
