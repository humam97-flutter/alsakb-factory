import { Nav } from "@/components/nav";
import { can, requireRole } from "@/lib/auth";

export default async function UsersLayout({ children }: { children: React.ReactNode }) {
  await requireRole(can.users);
  return (
    <>
      <div className="subnav noprint">
        <Nav items={[{ href: "/users", label: "الموظفون" }, { href: "/users/jobs", label: "الوظائف" }]} />
      </div>
      {children}
    </>
  );
}
