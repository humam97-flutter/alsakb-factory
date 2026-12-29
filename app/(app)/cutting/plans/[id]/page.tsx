import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, type IdPageProps } from "@/components/ui";
import { PrintButton } from "@/components/print-button";
import { NestSvg, YieldBar } from "@/components/nest-svg";
import { can, getMe } from "@/lib/auth";
import { cutTime, kerfAt, leadAt, mergeCutRates, withTech } from "@/lib/cut-cost";
import { cutPath } from "@/lib/cut-path";
import { getCutSettings } from "@/lib/cutting";
import { money, num } from "@/lib/labels";
import { partKeys } from "@/lib/dxf";
import { GCODE_POSTS, KERF_COMP } from "@/lib/gcode";
import type { Geom } from "@/lib/dxf-import";
import type { Placed, Rect } from "@/lib/nesting";
import { supabase } from "@/lib/supabase/server";
import { NestEditor } from "@/components/nest-editor";
import { cancelPlan, finishCut, saveLayout } from "../../actions";

export default async function PlanPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const s = await getCutSettings();
  const { data: c } = await db
    .from("cut_plans")
    .select("*, order:work_orders(id, no, product, client), plate:plates(*)")
    .eq("id", id)
    .maybeSingle();
  if (!c) notFound();
  const o = c.order as { id: string; no: number; product: string; client: string | null };
  const p = c.plate as { serial: number; grade: string; thickness: number; length_mm: number; width_mm: number; heat_no: string | null; cert_no: string | null; location: string | null };
  const placed = c.layout as Placed[];
  const { data: shapes } = await db.from("cut_parts").select("id, geometry").in("id", [...new Set(placed.map((x) => x.part_id))]).not("geometry", "is", null);
  const geoms = Object.fromEntries((shapes ?? []).map((x) => [x.id, x.geometry as Geom]));
  const rems = c.remnants as Rect[];
  // مسار القص ووقته التقديري
  const { data: st } = await db.from("settings").select("cut_rates").eq("id", 1).maybeSingle();
  const rates = mergeCutRates(st?.cut_rates);
  const kerf = kerfAt(withTech(s, rates), Number(p.thickness));
  const path = cutPath(placed, { kerf, lead: leadAt(rates, Number(p.thickness)), commonLine: !!rates.common_line, geoms });
  const tabs = rates.microjoint_mm > 0 ? placed.filter((x) => !rates.microjoint_max || Math.max(x.w, x.h) <= rates.microjoint_max).length : 0;
  const time = cutTime(rates, Number(p.thickness), path.cutLen - path.commonLen, path.pierces, 1, path.rapidLen);
  const showPath = sp.path !== "0";
  const draft = c.status === "draft";
  const edit = can.production(me.role);
  const editing = draft && edit && sp.edit === "1";
  const y = Number(c.plate_kg) ? (Number(c.parts_kg) / Number(c.plate_kg)) * 100 : 0;
  // جدول القطع: الاسم، القياس، العدد
  const keys = partKeys(placed);
  const parts = new Map<string, { key: string; name: string; size: string; n: number }>();
  for (const x of placed) {
    const size = x.shape === "rect" ? `${Math.round(Math.max(x.w, x.h))}×${Math.round(Math.min(x.w, x.h))}` : x.inner ? `Ø${x.d} / Ø${x.inner}` : `Ø${x.d}`;
    const k = `${x.part_id}`;
    const e = parts.get(k) ?? { key: keys.get(x.part_id) ?? "", name: x.name, size, n: 0 };
    e.n++;
    parts.set(k, e);
  }

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>مخطط قص · لوح #{p.serial}</h2>
        {draft ? <span className="pill tone-warn">ينتظر القص</span> : <span className="pill tone-ok">منفذ {c.done_at ? new Date(c.done_at).toLocaleDateString("en-CA") : ""}</span>}
      </div>
      <div className="actions noprint" style={{ marginTop: 0, marginBottom: 14 }}>
        <Link className="btn ghost" href={`/orders/${o.id}`}>أمر العمل #{o.no}</Link>
        <Link className="btn ghost" href={`/cutting/plans?order=${o.id}`}>كل مخططات الأمر</Link>
        <a className="btn" href={`/cutting/plans/${c.id}/gcode`} download title={`${GCODE_POSTS[rates.gcode_post].label} · ${KERF_COMP[rates.kerf_comp]}`}>تنزيل G-code للماكنة</a>
        <a className="btn ghost" href={`/cutting/plans/${c.id}/dxf`} download>تنزيل DXF للـ CNC</a>
        <a className="btn ghost" href={`/cutting/plans/${c.id}/dxf?remnants=1`} download>DXF مع البقايا</a>
        <Link className="btn ghost" href={`/cutting/plans/${c.id}${showPath ? "?path=0" : ""}`}>{showPath ? "إخفاء مسار القص" : "عرض مسار القص"}</Link>
        {draft && edit && <Link className="btn ghost" href={`/cutting/plans/${c.id}${editing ? "" : "?edit=1"}`}>{editing ? "إنهاء التعديل" : "تعديل المخطط باليد"}</Link>}
        <PrintButton />
      </div>

      <div className="nest-card">
        <div className="nest-head">
          <h3>{p.grade} · سمك {Number(p.thickness)} ملم · <bdi className="num ltr">{Number(p.length_mm)}×{Number(p.width_mm)}</bdi></h3>
          <span className="meta num">{[p.heat_no && `Heat ${p.heat_no}`, p.cert_no && `MTC ${p.cert_no}`, p.location].filter(Boolean).join(" · ")}</span>
        </div>
        {editing ? (
          <NestEditor id={c.id} L={Number(p.length_mm)} W={Number(p.width_mm)} edge={s.edge} kerf={kerf} minRemnant={s.minRemnant} placed={placed} geoms={geoms} action={saveLayout} />
        ) : (
          <NestSvg L={Number(p.length_mm)} W={Number(p.width_mm)} placed={placed} remnants={rems} edge={s.edge} geoms={geoms} path={showPath ? path : null} />
        )}
        <div className="nest-stats">
          <span>وزن اللوح <b>{num(c.plate_kg)}</b> كغم</span>
          <span>القطع <b>{num(c.parts_kg)}</b> كغم</span>
          <span>البقايا <b>{num(c.remnant_kg)}</b> كغم</span>
          <span>الهدر <b>{num(c.scrap_kg)}</b> كغم</span>
          <span>الاستغلال <b>{y.toFixed(1)}%</b></span>
          <span>كلفة المادة على الأمر <b>{money(c.material_cost)}</b></span>
          <span>خسارة الهدر <b>{money(c.loss_value)}</b></span>
        </div>
        <div className="nest-stats">
          <span>طول القص <b>{num(Math.round((path.cutLen - path.commonLen) / 100) / 10)}</b> م</span>
          {path.commonLen > 0 && <span>وفّرت الحافة المشتركة <b>{num(Math.round(path.commonLen / 100) / 10)}</b> م</span>}
          <span>الثقوب <b>{num(path.pierces)}</b></span>
          {tabs > 0 && <span>قطع بجسر Micro-joint <b>{num(tabs)}</b></span>}
          <span>التنقل بدون قص <b>{num(Math.round(path.rapidLen / 100) / 10)}</b> م</span>
          <span>وقت القص التقديري <b>{num(Math.round(time.minutes))}</b> دقيقة</span>
        </div>
        <div style={{ marginTop: 8 }}><YieldBar parts={Number(c.parts_kg)} remnant={Number(c.remnant_kg)} scrap={Number(c.scrap_kg)} /></div>
      </div>

      <div className="tbl">
        <table data-plain>
          <thead><tr><th>الرمز</th><th>القطعة</th><th className="n">القياس (ملم)</th><th className="n">العدد على هذا اللوح</th></tr></thead>
          <tbody>
            {[...parts.values()].map((x, i) => (
              <tr key={i}><td className="num">{x.key}</td><td>{x.name}</td><td className="n num"><bdi className="ltr">{x.size}</bdi></td><td className="n num">{x.n}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta">عرض خط القص {Math.round(kerf * 100) / 100} ملم، وحافة اللوح {s.edge} ملم محسوبة. القطع اللي عليها (مدوّرة) بالتلميح تنقص بالعرض.</p>
      <p className="meta">مسار القص: الرقم الأحمر ترتيب القطعة، والنقطة الحمرا مكان الثقب بالسكراب، والخط المنقط تنقل الماكنة. الفتحات والقطع اللي بداخلها تنقص قبل الحد الخارجي. ملف DXF ينكتب بنفس الترتيب ويا طبقة LEADIN لخطوط الدخول. الحافة المشتركة (البرتقالي) محسوبة بالوقت، وتتفعل بالماكنة من برنامج الـ CNC.</p>

      {draft && edit && (
        <div className="panel noprint" style={{ marginTop: 14 }}>
          <form action={finishCut}>
            <input type="hidden" name="id" value={c.id} />
            <b>بعد ما يخلص القص:</b>
            {rems.length ? (
              <div className="checks" style={{ margin: "8px 0" }}>
                {rems.map((r, i) => (
                  <label key={i}><input type="checkbox" name={`rem_${i}`} defaultChecked /> احفظ البقية {Math.round(Math.max(r.w, r.h))}×{Math.round(Math.min(r.w, r.h))} ملم كلوح بالمخزن</label>
                ))}
              </div>
            ) : (
              <p className="meta">ما بيه بقية بالحجم المسموح ({s.minRemnant} ملم)، الباقي كله هدر.</p>
            )}
            <div className="row">
              <button className="btn" type="submit">تم القص</button>
              <span className="meta">اللوح ينصرف، البقايا المأشرة ترجع ألواح بنفس رقم الصب، والهدر ينسجل على الأمر وينحسب بكلفته.</span>
            </div>
          </form>
          <form action={cancelPlan} style={{ marginTop: 10 }}>
            <input type="hidden" name="id" value={c.id} />
            <button className="btn ghost danger" type="submit" data-confirm="تلغي المخطط ويرجع اللوح متوفر؟">إلغاء المخطط</button>
          </form>
        </div>
      )}
    </>
  );
}
