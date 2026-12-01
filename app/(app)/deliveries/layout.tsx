import { can, requireRole } from "@/lib/auth";

export default async function DeliveriesLayout({ children }: { children: React.ReactNode }) {
  await requireRole(can.requests);
  return <>{children}</>;
}
