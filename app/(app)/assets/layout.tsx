import { can, requireRole } from "@/lib/auth";

export default async function AssetsLayout({ children }: { children: React.ReactNode }) {
  await requireRole(can.finance);
  return <>{children}</>;
}
