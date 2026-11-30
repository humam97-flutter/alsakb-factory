import { Alert, type PageProps } from "@/components/ui";
import { getMe } from "@/lib/auth";
import { getStores } from "@/lib/stores";
import { supabase } from "@/lib/supabase/server";
import type { Mat } from "../../voucher-form";
import { RequestForm } from "../request-form";

export default async function NewRequestPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const [{ data: materials }, { data: orders }, stores] = await Promise.all([
    db.from("materials").select("*").order("name"),
    db.from("work_orders").select("id, no, product").not("status", "in", "(delivered,cancelled)").order("no", { ascending: false }),
    getStores(),
  ]);
  return (
    <>
      <div className="bar"><h2>طلب مواد من المخزن</h2></div>
      <Alert error={sp.error} />
      <RequestForm
        materials={(materials ?? []) as Mat[]}
        stores={stores}
        orders={(orders ?? []).map((o) => ({ id: o.id, label: `#${o.no} · ${o.product}` }))}
        order={sp.order}
        me={me.full_name}
      />
    </>
  );
}
