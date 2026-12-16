import { notFound } from "next/navigation";
import { Alert, Pill } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { PART_REASON, today } from "@/lib/labels";
import { fmtHours, hoursPerCalendarDay, partLife, type Usage } from "@/lib/machines";
import { supabase } from "@/lib/supabase/server";
import { deletePart, deletePartChange } from "../../../actions";
import { ChangeForm, PartForm } from "../../../part-form";

type Props = { params: Promise<{ id: string; partId: string }>; searchParams: Promise<Record<string, string | undefined>> };

export default async function PartPage({ params, searchParams }: Props) {
  const { id, partId } = await params;
  const { error, ok } = await searchParams;
  const me = await getMe();
  const edit = can.production(me.role);
  const db = await supabase();
  const [{ data: p }, { data: m }, { data: u }, { data: changes }, { data: materials }] = await Promise.all([
    db.from("machine_parts").select("*, material:materials(name, qty, unit)").eq("id", partId).eq("machine_id", id).maybeSingle(),
    db.from("machines").select("hours_day").eq("id", id).maybeSingle(),
    db.from("machine_usage").select("*").eq("machine_id", id).maybeSingle(),
    db.from("part_changes").select("*, maint:maintenance(downtime_hours)").eq("part_id", partId).order("day"),
    edit ? db.from("materials").select("id, name, qty, unit").order("name") : Promise.resolve({ data: [] as { id: string; name: string; qty: number; unit: string }[] }),
  ]);
  if (!p) notFound();
  const usage = u as Usage | null;
  const meter = usage ? Number(usage.hours_total) : 0;
  const perDay = hoursPerCalendarDay(usage, Number(m?.hours_day ?? 8));
  const hist = changes ?? [];
  const l = partLife(p, hist, meter, perDay, today());
  const mat = p.material as { name: string; qty: number; unit: string } | null;
  const back = `/machines/${id}/parts/${partId}`;
  const mids = hist.map((c) => c.maintenance_id).filter(Boolean) as string[];
  const { data: costs } = mids.length
    ? await db.from("maintenance_costs").select("maintenance_id, cost_total").in("maintenance_id", mids)
    : { data: [] as { maintenance_id: string; cost_total: number }[] };
  const costMap = new Map((costs ?? []).map((c) => [c.maintenance_id, Number(c.cost_total)]));
  const costOf = (c: (typeof hist)[number]) => (c.maintenance_id ? costMap.get(c.maintenance_id) ?? 0 : 0);
  const totalCost = hist.reduce((s, c) => s + costOf(c), 0);
  return (
    <>
      <Alert error={error} ok={ok} />
      <div className="bar">
        <h2>{p.name}</h2>
        {p.part_no && <span className="pill tone-mut num">{p.part_no}</span>}
        <span className={`pill tone-${l.tone}`}>{l.label}</span>
      </div>
      <div className="kpis">
        <div className="kpi"><b>{l.changes}</b><span>مرات التبديل</span></div>
        <div className="kpi"><b>{l.lifeH ? fmtHours(l.lifeH) : l.lifeD ? `${Math.round(l.lifeD)} يوم` : "—"}</b><span>{l.source === "history" ? "معدل عمرها (من السجل)" : "عمرها المتوقع"}</span></div>
        <div className="kpi"><b>{l.usedH !== null ? fmtHours(l.usedH) : "—"}</b><span>{`اشتغلت من آخر تركيب${l.usedD !== null ? ` (${l.usedD} يوم)` : ""}`}</span></div>
        <div className="kpi"><b className={`tone-${l.tone}`}>{l.due ?? "—"}</b><span>{l.leftDays !== null && l.leftDays > 0 ? `التبديل المتوقع، بعد ${l.leftDays} يوم` : "التبديل المتوقع"}</span></div>
        <div className="kpi"><b>{totalCost.toLocaleString("en-US")}</b><span>كلفة تبديلاتها (د.ع)</span></div>
      </div>
      {(p.maker || p.spec || mat) && (
        <div className="panel" style={{ marginBottom: 12 }}>
          <div className="meta">
            {p.maker && <span>الشركة: {p.maker}</span>}
            <span>العدد بالماكنة: <span className="num">{Number(p.qty)}</span></span>
            {mat && <span>بالمخزن: {mat.name} (موجود <span className="num">{Number(mat.qty)}</span> {mat.unit})</span>}
          </div>
          {p.spec && <p style={{ whiteSpace: "pre-wrap", margin: "8px 0 0" }}>{p.spec}</p>}
        </div>
      )}

      {edit && (
        <>
          <h3 className="sec" id="change">تسجيل تبديل</h3>
          <ChangeForm partId={partId} back={back} meter={meter} canIssue={!!p.material_id} />
        </>
      )}

      <h3 className="sec">تاريخ تبديل هاي القطعة</h3>
      {hist.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>التاريخ</th><th className="n">العداد</th><th className="n">اشتغلت قبلها</th><th>السبب</th><th>بدّلها</th><th className="n">التوقف</th><th className="n">الكلفة</th><th>ملاحظات</th><th></th></tr></thead>
            <tbody>
              {hist.map((c, i) => {
                const prev = hist[i - 1];
                const gapD = prev ? Math.round((Date.parse(c.day) - Date.parse(prev.day)) / 86400000) : null;
                const gapH = prev && prev.hours_at !== null && c.hours_at !== null ? Number(c.hours_at) - Number(prev.hours_at) : null;
                const dt = (c.maint as unknown as { downtime_hours: number | null } | null)?.downtime_hours;
                return (
                  <tr key={c.id}>
                    <td className="num">{c.day}</td>
                    <td className="n num">{c.hours_at !== null ? fmtHours(Number(c.hours_at)) : "—"}</td>
                    <td className="n num">{gapH !== null ? fmtHours(gapH) : "—"}{gapD !== null && <div className="meta">{gapD} يوم</div>}</td>
                    <td><Pill map={PART_REASON} value={c.reason} /></td>
                    <td>{c.done_by}</td>
                    <td className="n num">{dt ? `${Number(dt)} س` : "—"}</td>
                    <td className="n num">{costOf(c) ? costOf(c).toLocaleString("en-US") : "—"}</td>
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
        <div className="empty">ما تبدلت بعد. أول تبديل تسجله يصير بداية الحساب، ومن التبديل الثاني نطلع معدل عمرها.</div>
      )}

      {edit && (
        <>
          <h3 className="sec">بيانات الجزء</h3>
          <PartForm p={p} machineId={id} materials={materials ?? []} withInstall={!hist.length} />
          <form action={deletePart} className="panel row" style={{ marginTop: 24 }}>
            <input type="hidden" name="id" value={p.id} />
            <input type="hidden" name="machine_id" value={id} />
            <label className="row" style={{ fontSize: 13 }}><input type="checkbox" name="confirm" value="yes" style={{ width: "auto" }} /> أؤكد حذف الجزء وسجل تبديله</label>
            <button className="btn danger" type="submit">حذف</button>
          </form>
        </>
      )}
    </>
  );
}
