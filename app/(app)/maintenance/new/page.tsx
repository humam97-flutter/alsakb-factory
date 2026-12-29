import { Alert, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { supabase } from "@/lib/supabase/server";
import { MaintForm } from "../maint-form";

export default async function NewMaintPage({ searchParams }: PageProps) {
  const me = await getMe();
  const { error, machine } = await searchParams;
  const db = await supabase();
  const [{ data: machines }, { data: workers }, { data: vendors }] = await Promise.all([
    db.from("machines").select("id, code, name"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
    db.from("suppliers").select("id, name").order("name"),
  ]);
  return (
    <>
      <div className="bar"><h2>أمر صيانة جديد</h2></div>
      <Alert error={error} />
      <MaintForm
        r={{ machine_id: machine ?? null, reported_by: me.full_name }}
        machines={(machines ?? []).sort((a, b) => Number(a.code) - Number(b.code))}
        workers={(workers ?? []).map((w) => ({ id: w.id, name: w.full_name }))}
        vendors={vendors ?? []}
        canEdit={can.production(me.role)}
      />
    </>
  );
}
