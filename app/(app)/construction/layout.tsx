import { can, requireRole } from "@/lib/auth";

export default async function ConstructionLayout({ children }: { children: React.ReactNode }) {
  await requireRole(can.finance);
  return <>{children}</>;
}
