import Link from "next/link";
import { notFound } from "next/navigation";
import { Nav } from "@/components/nav";
import { Pill } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { MACHINE_STATUS } from "@/lib/labels";
import { fmtHours } from "@/lib/machines";
import { supabase } from "@/lib/supabase/server";

// رأس بروفايل الماكنة: الصورة والبيانات الأساسية والتبويبات
export default async function MachineLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getMe();
  const db = await supabase();
  const [{ data: m }, { data: u }] = await Promise.all([
    db.from("machines").select("id, code, name, status, needs_air, needs_hydraulic, brand, model, serial_no, year_made, capacity, photo_path, operator:workers(full_name), center:work_centers(name)").eq("id", id).maybeSingle(),
    db.from("machine_usage").select("hours_total, days_total").eq("machine_id", id).maybeSingle(),
  ]);
  if (!m) notFound();
  const photo = m.photo_path ? (await db.storage.from("machines").createSignedUrl(m.photo_path, 3600)).data?.signedUrl : null;
  const op = m.operator as unknown as { full_name: string } | null;
  const center = m.center as unknown as { name: string } | null;
  const tabs = [
    { href: `/machines/${id}`, label: "نظرة عامة" },
    { href: `/machines/${id}/parts`, label: "الأجزاء والتبديل" },
    { href: `/machines/${id}/hours`, label: "ساعات وأيام العمل" },
    ...(can.production(me.role) ? [{ href: `/machines/${id}/edit`, label: "البيانات والصورة" }] : []),
  ];
  return (
    <>
      <div className="mhead">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="mphoto" src={photo} alt={m.name} />
        ) : (
          <div className="mphoto">بدون صورة</div>
        )}
        <div className="mbody">
          <div className="row">
            <h2>{m.code}. {m.name}</h2>
            <Pill map={MACHINE_STATUS} value={m.status} />
            {m.needs_air && <span className="pill tone-info">هواء مضغوط</span>}
            {m.needs_hydraulic && <span className="pill tone-info">هيدروليك</span>}
            <Link className="btn ghost sm" href={`/maintenance/quick?machine=${m.id}`}>بلّغ عن عطل</Link>
          </div>
          <div className="meta">
            {(m.brand || m.model) && <span>{[m.brand, m.model].filter(Boolean).join(" — ")}</span>}
            {m.serial_no && <span>S/N: <span className="num">{m.serial_no}</span></span>}
            {m.year_made && <span>صنع <span className="num">{m.year_made}</span></span>}
            {m.capacity && <span>{m.capacity}</span>}
            {center && <span>{center.name}</span>}
            {op && <span>المشغل: {op.full_name}</span>}
          </div>
          <div className="meta">
            <span>العداد: <b className="num">{fmtHours(u ? Number(u.hours_total) : null)}</b></span>
            <span>أيام العمل المسجلة: <b className="num">{u?.days_total ?? 0}</b></span>
          </div>
        </div>
      </div>
      <div className="subnav noprint"><Nav items={tabs} /></div>
      {children}
    </>
  );
}
