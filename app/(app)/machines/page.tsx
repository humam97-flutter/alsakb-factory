import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { MACHINE_STATUS, today } from "@/lib/labels";
import { fmtHours, hoursPerCalendarDay, partLife, type Usage } from "@/lib/machines";
import { supabase } from "@/lib/supabase/server";

export default async function MachinesPage({ searchParams }: PageProps) {
  const { error, ok, q = "", status = "", center = "", util = "" } = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const [{ data: machines }, { data: active }, { data: usage }, { data: centers }, { data: parts }, { data: changes }] = await Promise.all([
    db.from("machines").select("*, operator:workers(full_name), center:work_centers(name)"),
    db.from("work_orders").select("machines").eq("status", "in_progress"),
    db.from("machine_usage").select("*"),
    db.from("work_centers").select("id, name").eq("active", true).order("position"),
    db.from("machine_parts").select("id, machine_id, life_hours, life_days, installed_on, installed_hours").eq("active", true),
    db.from("part_changes").select("part_id, day, hours_at"),
  ]);
  const busy = new Map<string, number>();
  (active ?? []).forEach((o) => ((o.machines as string[]) ?? []).forEach((m) => busy.set(m, (busy.get(m) ?? 0) + 1)));
  const use = new Map((usage ?? []).map((u) => [u.machine_id as string, u as Usage]));
  const t = today();

  const needle = q.trim().toLowerCase();
  const all = (machines ?? []).sort((a, b) => Number(a.code) - Number(b.code));
  const list = all.filter(
    (m) =>
      (!status || m.status === status) &&
      (!center || m.work_center_id === center) &&
      (!util || (util === "air" && m.needs_air) || (util === "hyd" && m.needs_hydraulic)) &&
      (!needle || [m.code, m.name, m.brand, m.model, m.serial_no].some((v) => v && String(v).toLowerCase().includes(needle))),
  );

  // كم قطعة حان أو قرب تبديلها بكل ماكنة
  const dueParts = new Map<string, number>();
  for (const p of parts ?? []) {
    const m = all.find((x) => x.id === p.machine_id);
    if (!m) continue;
    const u = use.get(m.id) ?? null;
    const l = partLife(p, changes ?? [], u ? Number(u.hours_total) : 0, hoursPerCalendarDay(u, Number(m.hours_day ?? 8)), t);
    if (l.tone === "bad" || l.tone === "warn") dueParts.set(m.id, (dueParts.get(m.id) ?? 0) + 1);
  }

  const withPhoto = list.filter((m) => m.photo_path);
  const signed = withPhoto.length ? (await db.storage.from("machines").createSignedUrls(withPhoto.map((m) => m.photo_path), 3600)).data ?? [] : [];
  const photo = new Map(signed.map((s) => [s.path, s.signedUrl]));
  const counts = Object.fromEntries(Object.keys(MACHINE_STATUS).map((k) => [k, all.filter((m) => m.status === k).length]));

  return (
    <>
      <Alert error={error} ok={ok} />
      <form className="bar" method="get">
        <h2>المكائن</h2>
        <input name="q" type="search" placeholder="بحث بالاسم أو الرقم أو الموديل" defaultValue={q} aria-label="بحث" />
        <select name="status" defaultValue={status} aria-label="الحالة" style={{ width: 130 }}>
          <option value="">كل الحالات</option>
          {Object.entries(MACHINE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label} ({counts[k]})</option>)}
        </select>
        {!!centers?.length && (
          <select name="center" defaultValue={center} aria-label="القسم" style={{ width: 170 }}>
            <option value="">كل الأقسام</option>
            {centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        <select name="util" defaultValue={util} aria-label="الهواء والهيدروليك" style={{ width: 150 }}>
          <option value="">هواء وهيدروليك: الكل</option>
          <option value="air">تحتاج هواء ({all.filter((m) => m.needs_air).length})</option>
          <option value="hyd">بيها هيدروليك ({all.filter((m) => m.needs_hydraulic).length})</option>
        </select>
        <button className="btn ghost" type="submit">عرض</button>
        <Link className="btn ghost" href="/maintenance/new">بلّغ عن عطل</Link>
        {can.production(me.role) && <Link className="btn" href="/machines/new">+ ماكنة</Link>}
      </form>
      {!list.length && <div className="empty">ماكو مكائن تطابق البحث.</div>}
      <div className="grid">
        {list.map((m) => {
          const due = m.next_service && m.next_service <= t;
          const u = use.get(m.id);
          const op = m.operator as { full_name: string } | null;
          const c = m.center as { name: string } | null;
          const img = m.photo_path ? photo.get(m.photo_path) : null;
          return (
            <Link key={m.id} href={`/machines/${m.id}`} className={`card s-${MACHINE_STATUS[m.status].tone}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {img && <img className="mthumb" src={img} alt="" loading="lazy" />}
              <div className="row between">
                <span className="t">{m.code}. {m.name}</span>
                <Pill map={MACHINE_STATUS} value={m.status} />
              </div>
              <div className="meta">
                {(m.brand || m.model) && <span>{[m.brand, m.model].filter(Boolean).join(" ")}</span>}
                {m.capacity && <span>{m.capacity}</span>}
                {c && <span>{c.name}</span>}
                {m.needs_air && <span>هواء{m.air_pressure_bar != null ? ` ${Number(m.air_pressure_bar)} بار` : ""}</span>}
                {m.needs_hydraulic && <span>هيدروليك{m.hyd_pressure_bar != null ? ` ${Number(m.hyd_pressure_bar)} بار` : ""}</span>}
                {op && <span>المشغل: {op.full_name}</span>}
                {u && <span>العداد: <span className="num">{fmtHours(Number(u.hours_total))}</span></span>}
                {m.next_service && (
                  <span>
                    الصيانة: <span className="num">{m.next_service}</span> {due && <b className="tone-warn">مستحقة</b>}
                  </span>
                )}
                {dueParts.get(m.id) && <b className="tone-warn">{dueParts.get(m.id)} قطعة حان تبديلها</b>}
                {busy.get(m.id) && <span>عليها {busy.get(m.id)} أمر قيد التنفيذ</span>}
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}
