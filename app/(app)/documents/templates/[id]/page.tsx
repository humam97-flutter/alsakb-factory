import { notFound } from "next/navigation";
import { Alert, type IdPageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase/server";
import { TemplateForm } from "../template-form";

export default async function TemplatePage({ params, searchParams }: IdPageProps) {
  await requireRole(can.docs);
  const { id } = await params;
  const sp = await searchParams;
  if (id === "new") {
    return (
      <>
        <div className="bar"><h2>نموذج كتاب جديد</h2></div>
        <Alert error={sp.error} />
        <TemplateForm t={null} />
      </>
    );
  }
  const db = await supabase();
  const { data: t } = await db.from("letter_templates").select("*").eq("id", id).maybeSingle();
  if (!t) notFound();
  return (
    <>
      <div className="bar"><h2>تعديل نموذج: {t.name}</h2></div>
      <Alert error={sp.error} />
      <TemplateForm t={t} />
    </>
  );
}
