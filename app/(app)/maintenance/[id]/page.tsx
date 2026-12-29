import Link from "next/link";
import { notFound } from "next/navigation";
import { Upload } from "@/components/upload";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { MAINT_KIND, money, num } from "@/lib/labels";
import { MAINT_PRIORITY, MAINT_STAGE, STAGE_ORDER, fmtDuration, hoursBetween, repairHours } from "@/lib/maintenance";
import { supabase } from "@/lib/supabase/server";
import { addCheck, deleteCheck, deleteMaintenance, issuePart, setMaintPhoto, setStage, tickCheck } from "../actions";
import { MaintForm } from "../maint-form";

export default async function MaintPage({ params, searchParams }: IdPageProps) {
  const me = await getMe();
  const edit = can.production(me.role);
  const { id } = await params;
  const { error, ok } = await searchParams;
  const db = await supabase();
  const [{ data: r }, { data: machines }, { data: parts }, { data: materials }, { data: workers }, { data: vendors }, { data: checks }, { data: cost }] = await Promise.all([
    db.from("maintenance").select("*, machine:machines(code, name), plan:maintenance_plans(id, task)").eq("id", id).maybeSingle(),
    db.from("machines").select("id, code, name"),
    db.from("stock_moves").select("id, day, qty, unit_price, material:materials(name, unit)").eq("maintenance_id", id).order("day"),
    edit ? db.from("materials").select("id, name, spec, qty, unit, kind").gt("qty", 0).order("name") : Promise.resolve({ data: [] as any[] }),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
    db.from("suppliers").select("id, name").order("name"),
    db.from("maintenance_checks").select("*").eq("maintenance_id", id).order("sort"),
    db.from("maintenance_costs").select("*").eq("maintenance_id", id).maybeSingle(),
  ]);
  if (!r) notFound();
  const photo = r.photo_path ? (await db.storage.from("maintenance").createSignedUrl(r.photo_path, 3600)).data?.signedUrl : null;
  const m = r.machine as { code: string; name: string };
  const plan = r.plan as { id: string; task: string } | null;
  const partsCost = (parts ?? []).reduce((a, p) => a + Number(p.qty) * Number(p.unit_price), 0);
  const idx = STAGE_ORDER.indexOf(r.stage);
  const checked = (checks ?? []).filter((c) => c.ok !== null).length;
  const canTick = edit || me.role === "operator";
  const repair = repairHours(r);

  return (
    <>
      <Alert error={error} ok={ok} />
      <div className="bar">
        <div className="row">
          <h2>أمر صيانة #{r.no}</h2>
          <Pill map={MAINT_KIND} value={r.kind} />
          <Pill map={MAINT_PRIORITY} value={r.priority} />
        </div>
        <Link className="btn ghost" href={`/machines/${r.machine_id}`}>{m.code}. {m.name}</Link>
      </div>

      {/* المراحل */}
      <div className="panel">
        <ol className="msteps">
          {STAGE_ORDER.map((s, i) => (
            <li key={s} className={i < idx ? "done" : i === idx ? "cur" : ""}>
              {edit && i !== idx ? (
                <form action={setStage}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="stage" value={s} />
                  <button type="submit">{MAINT_STAGE[s].label}</button>
                </form>
              ) : (
                <span>{MAINT_STAGE[s].label}</span>
              )}
            </li>
          ))}
        </ol>
        <div className="meta">
          <span>البلاغ: <span className="num">{new Date(r.reported_at).toLocaleString("en-GB", { timeZone: "Asia/Baghdad", dateStyle: "short", timeStyle: "short" })}</span>{r.reported_by ? ` · ${r.reported_by}` : ""}</span>
          {r.started_at && <span>بدأ التصليح بعد {fmtDuration(hoursBetween(r.reported_at, r.started_at))}</span>}
          {r.stage === "done" && <span>وقت التصليح: {fmtDuration(repair)}</span>}
          {r.stage !== "done" && <span>مفتوح من {fmtDuration(hoursBetween(r.reported_at, new Date().toISOString()))}</span>}
          {r.hours_at !== null && <span>العداد: <span className="num">{num(r.hours_at)}</span> س</span>}
          {plan && <span>من خطة: <Link href={`/maintenance/plans/${plan.id}`}>{plan.task}</Link></span>}
        </div>
      </div>

      {/* صورة العطل */}
      <h3 className="sec">صورة العطل</h3>
      <div className="panel row" style={{ alignItems: "flex-start" }}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <a href={photo} target="_blank" rel="noreferrer"><img src={photo} alt="صورة العطل" style={{ maxWidth: 260, maxHeight: 200, borderRadius: 8, display: "block" }} /></a>
        ) : (
          <span className="meta">ماكو صورة.</span>
        )}
        {(edit || (r.reported_user === me.id && r.stage === "reported")) && (
          <Upload bucket="maintenance" folder={r.id} save={setMaintPhoto.bind(null, r.id)} label={photo ? "تبديل الصورة" : "+ صورة"} accept="image/*" />
        )}
      </div>

      {/* بنود الفحص */}
      <h3 className="sec" id="checks">قائمة الفحص {checks?.length ? <span className="meta">({checked} من {checks.length})</span> : null}</h3>
      <div className="panel">
        {checks?.length ? (
          <ul className="stages">
            {checks.map((c) => (
              <li key={c.id}>
                <span className={`pill tone-${c.ok === null ? "mut" : c.ok ? "ok" : "bad"}`}>{c.ok === null ? "☐" : c.ok ? "✓ سليم" : "✗ ملاحظة"}</span>
                <span className="name">{c.item}{c.note ? <span className="meta"> · {c.note}</span> : null}</span>
                {canTick && (
                  <form action={tickCheck} className="row" style={{ gap: 4 }}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="maintenance_id" value={r.id} />
                    <input name="note" defaultValue={c.note ?? ""} placeholder="ملاحظة" aria-label="ملاحظة" style={{ width: 140 }} />
                    <button className="btn ghost sm" type="submit" name="ok" value="yes">سليم</button>
                    <button className="btn ghost sm" type="submit" name="ok" value="no">بيه ملاحظة</button>
                    {c.ok !== null && <button className="btn ghost sm" type="submit" name="ok" value="">تراجع</button>}
                  </form>
                )}
                {edit && (
                  <form action={deleteCheck}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="maintenance_id" value={r.id} />
                    <button className="btn ghost sm" type="submit" aria-label="حذف البند">×</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="meta" style={{ marginTop: 0 }}>ماكو بنود فحص. الخطط الدورية تنسخ بنودها هنا تلقائياً.</p>
        )}
        {edit && (
          <form action={addCheck} className="row" style={{ marginTop: 10 }}>
            <input type="hidden" name="maintenance_id" value={r.id} />
            <input name="item" placeholder="بند جديد: فحص ضغط الهواء" aria-label="بند جديد" style={{ flex: "1 1 220px", width: "auto" }} />
            <button className="btn ghost" type="submit">+ بند</button>
          </form>
        )}
      </div>

      {/* قطع الغيار */}
      <h3 className="sec">قطع الغيار المصروفة {partsCost > 0 && <span className="meta">({money(partsCost)})</span>}</h3>
      <div className="panel">
        {parts?.length ? (
          <ul className="stages">
            {parts.map((p) => {
              const mt = p.material as unknown as { name: string; unit: string };
              return (
                <li key={p.id}>
                  <span className="num meta">{p.day}</span>
                  <span className="name">{mt.name}: {num(p.qty)} {mt.unit}</span>
                  <span className="num">{money(Number(p.qty) * Number(p.unit_price))}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
        {edit && (
          <form action={issuePart} className="row" style={{ marginTop: parts?.length ? 10 : 0 }}>
            <input type="hidden" name="maintenance_id" value={r.id} />
            <select name="material_id" required defaultValue="" aria-label="القطعة" style={{ flex: "1 1 220px", width: "auto" }}>
              <option value="" disabled>اختر قطعة من المخزن</option>
              {[...(materials ?? [])].sort((a, b) => Number(b.kind === "قطع غيار") - Number(a.kind === "قطع غيار")).map((x) => (
                <option key={x.id} value={x.id}>{x.name}{x.spec ? ` · ${x.spec}` : ""} (باقي {num(x.qty)} {x.unit})</option>
              ))}
            </select>
            <input name="qty" type="number" step="any" min="0" required placeholder="الكمية" aria-label="الكمية" style={{ width: 100 }} />
            <button className="btn ghost" type="submit">صرف للصيانة</button>
          </form>
        )}
        <p className="meta" style={{ marginBottom: 0 }}>القطعة تنسحب من المخزن وكلفتها تنضاف لكلفة الصيانة.</p>
      </div>

      {cost && (
        <div className="kpis" style={{ marginTop: 16 }}>
          <div className="kpi"><span>قطع المخزن</span><b>{money(cost.cost_parts)}</b></div>
          <div className="kpi"><span>الشركة الخارجية</span><b>{money(cost.cost_vendor)}</b></div>
          <div className="kpi"><span>كلف ثانية</span><b>{money(cost.cost_manual)}</b></div>
          <div className="kpi"><span>المجموع</span><b>{money(cost.cost_total)}</b></div>
        </div>
      )}

      <h3 className="sec">التفاصيل</h3>
      {edit ? (
        <MaintForm
          r={r}
          machines={(machines ?? []).sort((a, b) => Number(a.code) - Number(b.code))}
          workers={(workers ?? []).map((w) => ({ id: w.id, name: w.full_name }))}
          vendors={vendors ?? []}
          canEdit
        />
      ) : (
        <div className="panel">
          <p style={{ marginTop: 0 }}>{r.description}</p>
          {r.cause && <p>السبب: {r.cause}</p>}
          {r.fix && <p>الحل: {r.fix}</p>}
        </div>
      )}
      {edit && (
        <form action={deleteMaintenance} style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={r.id} />
          <button className="btn ghost sm" type="submit">حذف أمر الصيانة</button>
        </form>
      )}
    </>
  );
}
