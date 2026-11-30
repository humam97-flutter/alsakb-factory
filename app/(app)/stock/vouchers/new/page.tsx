import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { today, VOUCHER_KIND } from "@/lib/labels";
import { getStores } from "@/lib/stores";
import { supabase } from "@/lib/supabase/server";
import { VoucherForm, type Mat } from "../../voucher-form";

const HELP: Record<string, string> = {
  issue: "صرف مواد من المخزن. إذا اخترت أمر عمل، قيمتها تنضاف لكلفته. ما يقبل أكثر من الرصيد.",
  receive: "مواد وصلت. إذا كتبت سعر، سعر المادة يتحدث بالمعدل المرجّح. للمواد اللي إجت بفاتورة شراء استعمل «إدخال للمخزن» من الفاتورة.",
  return: "مواد زادت بالورشة ورجعت للمخزن. ترجع الكمية للرصيد وتنقص من كلفة أمر العمل.",
};

export default async function NewVoucherPage({ searchParams }: PageProps) {
  await requireRole(can.stock);
  const sp = await searchParams;
  const kind = (["issue", "receive", "return"].includes(sp.kind ?? "") ? sp.kind : "issue") as "issue" | "receive" | "return";
  const db = await supabase();
  const [{ data: materials }, { data: orders }, { data: suppliers }] = await Promise.all([
    db.from("materials").select("*").order("name"),
    db.from("work_orders").select("id, no, product").not("status", "in", "(delivered,cancelled)").order("no", { ascending: false }),
    db.from("suppliers").select("id, name").eq("active", true).order("name"),
  ]);
  return (
    <>
      <div className="bar">
        <h2>{VOUCHER_KIND[kind].label}</h2>
        {(["issue", "receive", "return"] as const).map((k) => (
          <Link key={k} className={`btn sm ${k === kind ? "" : "ghost"}`} href={`/stock/vouchers/new?kind=${k}${sp.order ? `&order=${sp.order}` : ""}`}>{VOUCHER_KIND[k].label}</Link>
        ))}
      </div>
      <Alert error={sp.error} />
      <p className="meta">{HELP[kind]}</p>
      <VoucherForm
        kind={kind}
        materials={(materials ?? []) as Mat[]}
        orders={(orders ?? []).map((o) => ({ id: o.id, label: `#${o.no} · ${o.product}` }))}
        suppliers={suppliers ?? []}
        order={sp.order}
        today={today()}
        stores={await getStores()}
        store={sp.store}
      />
    </>
  );
}
