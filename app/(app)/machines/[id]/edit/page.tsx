import { Alert, type IdPageProps } from "@/components/ui";
import { Upload } from "@/components/upload";
import { can, requireRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase/server";
import { removeMachinePhoto, setMachinePhoto } from "../../actions";
import { MachineForm } from "../../machine-form";

export default async function EditMachinePage({ params, searchParams }: IdPageProps) {
  await requireRole(can.production);
  const { id } = await params;
  const { error, ok } = await searchParams;
  const db = await supabase();
  const [{ data: m }, { data: workers }, { data: centers }] = await Promise.all([
    db.from("machines").select("*").eq("id", id).maybeSingle(),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
    db.from("work_centers").select("id, name").eq("active", true).order("position"),
  ]);
  if (!m) return null;
  return (
    <>
      <Alert error={error} ok={ok} />
      <h3 className="sec" style={{ marginTop: 0 }}>صورة الماكنة</h3>
      <div className="panel row">
        <Upload bucket="machines" folder={id} save={setMachinePhoto.bind(null, id)} label={m.photo_path ? "تبديل الصورة" : "+ رفع صورة"} accept="image/*" single />
        {m.photo_path && (
          <form action={removeMachinePhoto}>
            <input type="hidden" name="id" value={id} />
            <button className="btn ghost" type="submit">شيل الصورة</button>
          </form>
        )}
      </div>
      <h3 className="sec">البيانات</h3>
      <MachineForm m={m} workers={workers ?? []} centers={centers ?? []} />
    </>
  );
}
