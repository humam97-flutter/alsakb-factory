import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { type IdPageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { getBrand } from "@/lib/brand";
import { supabase } from "@/lib/supabase/server";
import { Letter } from "../../letter";

export default async function PrintLetterPage({ params }: IdPageProps) {
  await requireRole(can.docs);
  const { id } = await params;
  const db = await supabase();
  const [{ data: d }, brand] = await Promise.all([db.from("documents").select("*").eq("id", id).maybeSingle(), getBrand()]);
  if (!d) notFound();
  return (
    <div className="paper">
      <div className="noprint actions" style={{ marginTop: 0, marginBottom: 16, paddingTop: 0, borderTop: 0 }}><PrintButton /></div>
      <Letter d={d} brand={brand} />
    </div>
  );
}
