import { Alert, type PageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { getBrand } from "@/lib/brand";
import { supabase } from "@/lib/supabase/server";
import { DocForm } from "../doc-form";

export default async function NewDocumentPage({ searchParams }: PageProps) {
  await requireRole(can.docs);
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: orders }, { data: replyTo }, { data: tpl }, brand, { data: projects }] = await Promise.all([
    db.from("work_orders").select("id, no, product").order("no", { ascending: false }).limit(300),
    sp.reply_to
      ? db.from("documents").select("id, ref_no, subject, party").eq("id", sp.reply_to).maybeSingle()
      : Promise.resolve({ data: null }),
    sp.template
      ? db.from("letter_templates").select("key, name, kind, subject, to_line, body, cc").eq("id", sp.template).maybeSingle()
      : Promise.resolve({ data: null }),
    getBrand(),
    db.from("projects").select("id, no, name").order("no", { ascending: false }).limit(200),
  ]);
  const letter = tpl
    ? {
        kind: tpl.kind ?? "outgoing",
        subject: tpl.subject ?? undefined,
        to_line: tpl.to_line ?? undefined,
        body: tpl.body ?? undefined,
        cc: tpl.cc ?? undefined,
        template_key: tpl.key ?? `custom`,
        status: "done",
      }
    : replyTo
      ? { to_line: replyTo.party ? `${replyTo.party} المحترمين` : undefined, body: "إشارة إلى كتابكم المرقم [رقم كتابهم] في [تاريخه]،\n\n[نص الرد]\n\nمع التقدير." }
      : {};
  const defaults = {
    kind: sp.kind,
    project_id: sp.project,
    order_id: sp.order,
    party: replyTo?.party ?? undefined,
    subject: replyTo ? `رد على: ${replyTo.subject}` : undefined,
    status: replyTo ? "done" : undefined,
    signer: tpl || replyTo ? (brand.manager_name ?? undefined) : undefined,
    signer_title: tpl || replyTo ? "المدير المفوض" : undefined,
    ...letter,
  };
  return (
    <>
      <div className="bar"><h2>{tpl ? `كتاب جديد: ${tpl.name}` : replyTo ? "كتاب رد" : "مستند جديد"}</h2></div>
      <Alert error={sp.error} />
      <DocForm d={null} orders={orders ?? []} projects={projects ?? []} defaults={defaults} replyTo={replyTo} />
    </>
  );
}
