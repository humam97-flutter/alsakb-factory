import Link from "next/link";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { PART_REASON, today } from "@/lib/labels";
import { fmtHours, hoursPerCalendarDay, partLife, type Usage } from "@/lib/machines";
import { supabase } from "@/lib/supabase/server";
import { deletePartChange } from "../../actions";
import { PartForm } from "../../part-form";

export default async function MachinePartsPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  const me = await getMe();
  const edit = can.production(me.role);
  const db = await supabase();
  const [{ data: m }, { data: u }, { data: parts }, { data: changes }, { data: materials }] = await Promise.all([
    db.from("machines").select("hours_day").eq("id", id).maybeSingle(),
    db.from("machine_usage").select("*").eq("machine_id", id).maybeSingle(),
    db.from("machine_parts").select("*").eq("machine_id", id).order("name"),
    db.from("part_changes").select("*, part:machine_parts(name, part_no)").eq("machine_id", id).order("day", { ascending: false }),
    edit ? db.from("materials").select("id, name, qty, unit").order("name") : Promise.resolve({ data: [] as { id: string; name: string; qty: number; unit: string }[] }),
  ]);
  const t = today();
  const usage = u as Usage | null;
  const meter = usage ? Number(usage.hours_total) : 0;
  const perDay = hoursPerCalendarDay(usage, Number(m?.hours_day ?? 8));
  const hist = changes ?? [];
  const rows = (parts ?? []).map((p) => ({ p, l: partLife(p, hist, meter, perDay, t) }));
  // الأقرب للتبديل فوك
  rows.sort((a, b) => (a.l.leftDays ?? 1e9) - (b.l.leftDays ?? 1e9));
  const back = `/machines/${id}/parts`;
  return (
    <>
      <Alert error={error} ok={ok} />
      <p className="meta">
        الماكنة تشتغل بالمعدل <b className="num">{perDay.toFixed(1)}</b> ساعة لكل يوم تقويمي
        {usage && usage.days_30 > 0 ? " (من آخر 30 يوم)" : " (من الساعات المعتادة، سجّل أيام العمل حتى يصير أدق)"}. العمر المتوقع لكل قطعة يا مكتوب، يا محسوب من معدل الفترة بين تبديلاتها.
      </p>
      {rows.length ? (
        <div className="tbl">
          <table>
            <thead>
              <tr><th>الجزء</th><th>رقم القطعة</th><th>الشركة</th><th className="n">العدد</th><th>آخر تركيب</th><th className="n">اشتغلت</th><th className="n">العمر المتوقع</th><th>الاستهلاك</th><th>التبديل المتوقع</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map(({ p, l }) => (
                <tr key={p.id}>
                  <td><Link href={`/machines/${id}/parts/${p.id}`}>{p.name}</Link></td>
                  <td className="num">{p.part_no ?? "—"}</td>
                  <td>{p.maker ?? "—"}</td>
                  <td className="n num">{Number(p.qty)}</td>
                  <td className="num">{p.installed_on ?? "—"}</td>
                  <td className="n num">{l.usedH !== null ? fmtHours(l.usedH) : "—"}{l.usedD !== null && <div className="meta">{l.usedD} يوم</div>}</td>
                  <td className="n num">
                    {l.lifeH ? fmtHours(l.lifeH) : l.lifeD ? `${Math.round(l.lifeD)} يوم` : "—"}
                    {l.source === "history" && <div className="meta">من السجل ({l.changes} تبديل)</div>}
                  </td>
                  <td>
                    {l.pct !== null ? (
                      <div className={`lifebar tone-${l.tone}`} title={`${Math.round(l.pct * 100)}%`}><i style={{ width: `${Math.min(100, Math.round(l.pct * 100))}%` }} /></div>
                    ) : "—"}
                  </td>
                  <td className="num">
                    <span className={`pill tone-${l.tone}`}>{l.label}</span>
                    {l.due && <div className="meta">{l.due}{l.leftDays !== null && l.leftDays > 0 ? ` (بعد ${l.leftDays} يوم)` : ""}</div>}
                  </td>
                  <td>{edit && <Link className="btn ghost sm" href={`/machines/${id}/parts/${p.id}#change`}>تبديل</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ما مضاف أجزاء لهاي الماكنة. ضيف الأجزاء المهمة (المحرك، الفوهة، العدسة، السير، البلوف...) حتى نتابع تبديلها.</div>
      )}

      {edit && (
        <details style={{ marginTop: 12 }}>
          <summary className="btn">+ جزء جديد</summary>
          <div style={{ marginTop: 10 }}><PartForm p={null} machineId={id} materials={materials ?? []} withInstall /></div>
        </details>
      )}

      <h3 className="sec">سجل القطع المبدلة</h3>
      {hist.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th>الجزء</th><th>رقم القطعة</th><th className="n">العداد</th><th>السبب</th><th>بدّلها</th><th>ملاحظات</th><th></th></tr></thead>
            <tbody>
              {hist.map((c) => {
                const p = c.part as { name: string; part_no: string | null };
                return (
                  <tr key={c.id}>
                    <td className="num">{c.day}</td>
                    <td><Link href={`/machines/${id}/parts/${c.part_id}`}>{p.name}</Link></td>
                    <td className="num">{p.part_no ?? "—"}</td>
                    <td className="n num">{c.hours_at !== null ? fmtHours(Number(c.hours_at)) : "—"}</td>
                    <td><Pill map={PART_REASON} value={c.reason} /></td>
                    <td>{c.done_by}</td>
                    <td style={{ whiteSpace: "normal" }}>{c.notes}</td>
                    <td>
                      {edit && (
                        <form action={deletePartChange}>
                          <input type="hidden" name="id" value={c.id} />
                          <input type="hidden" name="back" value={back} />
                          <button className="btn ghost sm" type="submit" aria-label="حذف التبديل">×</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ما مسجل أي تبديل بعد.</div>
      )}
    </>
  );
}
