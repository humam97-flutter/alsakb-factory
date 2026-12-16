import { Alert, Input, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { addDays, today } from "@/lib/labels";
import { fmtHours } from "@/lib/machines";
import { supabase } from "@/lib/supabase/server";
import { deleteHours, saveHours } from "../../actions";

// كل يوم شغلت بيه الماكنة وكم ساعة؛ منها نعرف العداد وعمر القطع
export default async function MachineHoursPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  const me = await getMe();
  const edit = can.stages(me.role);
  const db = await supabase();
  const since = addDays(today(), -365);
  const [{ data: m }, { data: rows }] = await Promise.all([
    db.from("machines").select("hours_day").eq("id", id).maybeSingle(),
    db.from("machine_hours").select("day, hours, notes").eq("machine_id", id).gte("day", since).order("day", { ascending: false }),
  ]);
  const list = rows ?? [];
  // مجموع كل شهر
  const months = new Map<string, { hours: number; days: number }>();
  for (const r of list) {
    const k = r.day.slice(0, 7);
    const v = months.get(k) ?? { hours: 0, days: 0 };
    v.hours += Number(r.hours);
    v.days += 1;
    months.set(k, v);
  }
  return (
    <>
      <Alert error={error} ok={ok} />
      {edit && (
        <form action={saveHours} className="panel row">
          <input type="hidden" name="machine_id" value={id} />
          <Input name="day" label="اليوم" type="date" value={today()} />
          <Input name="hours" label="ساعات الشغل" type="number" value={m?.hours_day ?? 8} required />
          <Input name="notes" label="ملاحظة" />
          <button className="btn" type="submit">تسجيل</button>
        </form>
      )}
      <p className="meta">نفس اليوم إذا تسجله مرة ثانية تتبدل ساعاته. العداد = قراءة البداية + مجموع هاي الساعات.</p>

      {months.size > 0 && (
        <>
          <h3 className="sec">حسب الشهر</h3>
          <div className="tbl">
            <table>
              <thead><tr><th>الشهر</th><th className="n">أيام العمل</th><th className="n">الساعات</th><th className="n">معدل اليوم</th></tr></thead>
              <tbody>
                {[...months.entries()].map(([k, v]) => (
                  <tr key={k}>
                    <td className="num">{k}</td>
                    <td className="n num">{v.days}</td>
                    <td className="n num">{fmtHours(v.hours)}</td>
                    <td className="n num">{(v.hours / v.days).toFixed(1)} س</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="sec">الأيام (آخر سنة)</h3>
      {list.length ? (
        <div className="tbl">
          <table>
            <thead><tr><th>اليوم</th><th className="n">الساعات</th><th>ملاحظة</th><th></th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.day}>
                  <td className="num">{r.day}</td>
                  <td className="n num">{Number(r.hours)}</td>
                  <td style={{ whiteSpace: "normal" }}>{r.notes}</td>
                  <td>
                    {edit && (
                      <form action={deleteHours}>
                        <input type="hidden" name="machine_id" value={id} />
                        <input type="hidden" name="day" value={r.day} />
                        <button className="btn ghost sm" type="submit" aria-label={`حذف ${r.day}`}>×</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">ما مسجل أيام عمل بعد. سجّل كل يوم كم ساعة اشتغلت الماكنة حتى نحسب عمر القطع.</div>
      )}
    </>
  );
}
