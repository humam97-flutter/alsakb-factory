import { Alert, type PageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase/server";
import { PurchaseHeadForm } from "../head-form";

export default async function NewPurchasePage({ searchParams }: PageProps) {
  await requireRole(can.finance);
  const { error, supplier, kind, order } = await searchParams;
  const db = await supabase();
  const [{ data: suppliers }, { data: orders }] = await Promise.all([
    db.from("suppliers").select("id, name").eq("active", true).order("name"),
    db.from("work_orders").select("id, no, product").not("status", "in", "(delivered,cancelled)").order("no", { ascending: false }).limit(200),
  ]);
  return (
    <>
      <div className="bar"><h2>فاتورة شراء جديدة</h2></div>
      <Alert error={error} />
      <PurchaseHeadForm r={null} suppliers={suppliers ?? []} orders={orders ?? []} supplierId={supplier} kind={order ? "order" : kind} orderId={order} />
    </>
  );
}
