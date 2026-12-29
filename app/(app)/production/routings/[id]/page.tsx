import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { num } from "@/lib/labels";
import { PRODUCT_TYPE } from "@/lib/planning";
import { supabase } from "@/lib/supabase/server";
import { deleteRouting, deleteRoutingStep, moveRoutingStep, saveRouting, saveRoutingStep } from "../../wo-actions";

type Step = { id: string; position: number; name: string; work_center_id: string | null; machine_id: string | null; plan_hours: number | null; weight_pct: number | null; instructions: string | null; checklist: string[] };

export default async function RoutingPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getMe();
  const edit = can.production(me.role);
  const db = await supabase();
  const [{ data: r }, { data: steps }, { data: centers }, { data: machines }] = await Promise.all([
    db.from("routings").select("*").eq("id", id).maybeSingle(),
    db.from("routing_steps").select("*").eq("routing_id", id).order("position"),
    db.from("work_centers").select("id, name").eq("active", true).order("position"),
    db.from("machines").select("id, name").order("name"),
  ]);
  if (!r) notFound();
  const ss = (steps ?? []) as Step[];
  const cName = new Map((centers ?? []).map((c) => [c.id, c.name]));
  const pct = ss.reduce((a, s) => a + Number(s.weight_pct ?? 0), 0);
  const hrs = ss.reduce((a, s) => a + Number(s.plan_hours ?? 0), 0);

  const StepFields = ({ s }: { s?: Step }) => (
    <div className="fields" style={{ marginTop: 6 }}>
      <input type="hidden" name="routing_id" value={id} />
      {s && <input type="hidden" name="id" value={s.id} />}
      <label>اسم المرحلة<input name="name" defaultValue={s?.name ?? ""} required /></label>
      <label>مركز العمل
        <select name="work_center_id" defaultValue={s?.work_center_id ?? ""}>
          <option value="">—</option>
          {(centers ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label>الماكنة
        <select name="machine_id" defaultValue={s?.machine_id ?? ""}>
          <option value="">—</option>
          {(machines ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      <label>ساعات مخططة<input name="plan_hours" type="number" step="0.25" min="0" defaultValue={s?.plan_hours ?? ""} /></label>
      <label>حصتها من الشغل %<input name="weight_pct" type="number" step="any" min="0" max="100" defaultValue={s?.weight_pct ?? ""} /></label>
      <label className="full">تعليمات العمل<textarea name="instructions" rows={2} defaultValue={s?.instructions ?? ""} /></label>
      <label className="full">قائمة الفحص (بند بكل سطر)<textarea name="checklist" rows={3} defaultValue={(s?.checklist ?? []).join("\n")} /></label>
    </div>
  );

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>مسار: {r.name}</h2>
        <Link className="btn ghost" href="/production/routings">كل المسارات</Link>
      </div>
      <div className="kpis">
        <div className="kpi"><span>المراحل</span><b className="num">{ss.length}</b></div>
        <div className="kpi"><span>الساعات المخططة</span><b className="num">{hrs ? num(hrs) : "تنحسب من الوزن"}</b></div>
        <div className="kpi"><span>مجموع الحصص</span><b className={`num${pct && Math.round(pct) !== 100 ? " neg" : ""}`}>{pct ? `${num(pct)}%` : "—"}</b></div>
      </div>
      {!hrs && <p className="meta">إذا ما كتبت ساعات، «التخطيط التلقائي» يحسبها من وزن الأمر ونوعه ويوزعها حسب الحصص.</p>}

      <ol className="stages panel">
        {ss.map((s, i) => (
          <li key={s.id}>
            <span className="name">{i + 1}. {s.name}{s.work_center_id && <span className="meta"> · {cName.get(s.work_center_id)}</span>}</span>
            {s.plan_hours ? <span className="meta num">{num(s.plan_hours)} س</span> : null}
            {s.weight_pct ? <span className="meta num">{num(s.weight_pct)}%</span> : null}
            {s.checklist?.length ? <span className="meta">فحص {s.checklist.length}</span> : null}
            {edit && (
              <>
                <span className="seg" role="group" aria-label="ترتيب">
                  {(["up", "down"] as const).map((d) => (
                    <form key={d} action={moveRoutingStep} style={{ display: "contents" }}>
                      <input type="hidden" name="routing_id" value={id} />
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="dir" value={d} />
                      <button type="submit" aria-label={d === "up" ? "لفوق" : "لجوة"}>{d === "up" ? "↑" : "↓"}</button>
                    </form>
                  ))}
                </span>
                <form action={deleteRoutingStep}>
                  <input type="hidden" name="routing_id" value={id} />
                  <input type="hidden" name="id" value={s.id} />
                  <button className="btn ghost sm" type="submit" aria-label={`حذف ${s.name}`}>×</button>
                </form>
                <details className="stage-more">
                  <summary className="meta">تعديل</summary>
                  <form action={saveRoutingStep}>
                    <StepFields s={s} />
                    <button className="btn ghost sm" type="submit">حفظ</button>
                  </form>
                </details>
              </>
            )}
            {!edit && s.instructions && <div className="instr stage-more">{s.instructions}</div>}
          </li>
        ))}
      </ol>

      {edit && (
        <>
          <h3 className="sec">إضافة مرحلة</h3>
          <form action={saveRoutingStep} className="panel">
            <StepFields />
            <div className="actions"><button className="btn" type="submit">+ إضافة</button></div>
          </form>

          <h3 className="sec">بيانات المسار</h3>
          <form action={saveRouting} className="panel row" style={{ gap: 6 }}>
            <input type="hidden" name="id" value={id} />
            <input name="name" defaultValue={r.name} aria-label="الاسم" style={{ flex: "2 1 200px", width: "auto" }} />
            <select name="product_type" defaultValue={r.product_type ?? ""} aria-label="نوع المنتج" style={{ width: 130 }}>
              <option value="">نوع المنتج</option>
              {Object.entries(PRODUCT_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input name="notes" defaultValue={r.notes ?? ""} placeholder="ملاحظات" aria-label="ملاحظات" style={{ flex: "2 1 200px", width: "auto" }} />
            <select name="active" defaultValue={r.active ? "yes" : "no"} aria-label="الحالة" style={{ width: 100 }}>
              <option value="yes">فعّال</option>
              <option value="no">موقوف</option>
            </select>
            <button className="btn ghost" type="submit">حفظ</button>
          </form>
          <form action={deleteRouting} style={{ marginTop: 10 }}>
            <input type="hidden" name="id" value={id} />
            <button className="btn ghost sm" type="submit">حذف المسار</button>
          </form>
        </>
      )}
    </>
  );
}
