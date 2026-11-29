import { Alert, type PageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { CountForm } from "./count-form";

export default async function CountPage({ searchParams }: PageProps) {
  await requireRole(can.stock);
  const sp = await searchParams;
  const db = await supabase();
  const { data } = await db.from("materials").select("id, code, name, spec, unit, qty, unit_price, currency, kind, location").order("kind").order("name");
  return (
    <>
      <Alert error={sp.error} />
      <div className="bar"><h2>الجرد</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>اطبع القائمة أو امشِ بالتابلت، واكتب العد الفعلي لكل مادة. عند الاعتماد ينسجل سند جرد واحد بكل الفروقات ويتعدل الرصيد.</p>
      <CountForm materials={(data ?? []) as never} today={today()} />
    </>
  );
}
