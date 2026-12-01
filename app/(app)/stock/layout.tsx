import { Nav } from "@/components/nav";

export default function StockLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="subnav noprint">
        <Nav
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
