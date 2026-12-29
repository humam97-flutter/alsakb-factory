import Link from "next/link";
import { Elapsed } from "@/components/elapsed";
import { num } from "@/lib/labels";
import { bomShort, checklistOf, DOWN_REASONS, fmtMin, LOG_KIND, readiness, type Bom } from "@/lib/production";
import { supabase } from "@/lib/supabase/server";
import { addBomLine, addTimeLog, deleteBomLine, deleteTimeLog, saveStageDetails, startTimer, stopTimer, toggleCheck } from "../../production/wo-actions";

export type Log = { id: string; stage_id: string; worker_id: string | null; kind: string; reason: string | null; started_at: string; ended_at: string | null; minutes: number | null; note: string | null };
type Stage = { id: string; name: string; status: string; instructions: string | null; checklist: unknown; qty_done: number; qty_rejected: number; plan_hours: number | null; hours: number | null; work_center_id: string | null };
type W = { id: string; full_name: string };

// جاهزية الأمر للورشة
export async function OrderReadiness({ order, stages }: { order: { id: string; due_date: string | null; status: string }; stages: { plan_start: string | null; work_center_id: string | null }[] }) {
  if (!["new", "in_progress", "on_hold"].includes(order.status)) return null;
  const db = await supabase();
  const [{ data: bom }, { count: files }, { count: drws }] = await Promise.all([
    db.from("work_order_material_status").select("qty_plan, issued, on_hand, material_id").eq("order_id", order.id),
    db.from("order_files").select("id", { count: "exact", head: true }).eq("order_id", order.id),
    db.from("drawings").select("id", { count: "exact", head: true }).eq("order_id", order.id),
  ]);
  const items = readiness(order, stages, (bom ?? []) as Bom[], files ?? 0, drws ?? 0);
  const ok = items.filter((i) => i.ok).length;
  return (
    <details className="panel ready-box" open={ok < items.length && order.status === "new"} style={{ marginTop: 10 }}>
      <summary>
        <b>جاهزية الأمر للتنفيذ</b> <span className={`pill tone-${ok === items.length ? "ok" : ok >= items.length - 2 ? "warn" : "bad"}`}><span className="num">{ok}/{items.length}</span></span>
      </summary>
      <ul className="ready-list">
        {items.map((i) => (
          <li key={i.label} className={i.ok ? "ok" : "no"}>
            <span aria-hidden="true">{i.ok ? "✓" : "○"}</span> {i.label}
            {!i.ok && i.hint && <span className="meta"> · {i.href ? <Link href={i.href}>{i.hint}</Link> : i.hint}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

// قائمة المواد المخططة مقابل المصروف والموجود
export async function OrderBom({ orderId, canEdit, stages }: { orderId: string; canEdit: boolean; stages: { id: string; name: string }[] }) {
  const db = await supabase();
  const [{ data: rows }, { data: mats }] = await Promise.all([
    db.from("work_order_material_status").select("*").eq("order_id", orderId).order("material_name"),
    canEdit ? db.from("materials").select("id, name, unit, qty").order("name").limit(1000) : Promise.resolve({ data: [] as { id: string; name: string; unit: string; qty: number }[] }),
  ]);
  const list = rows ?? [];
  const sName = new Map(stages.map((s) => [s.id, s.name]));
  const short = list.filter((b) => !b.material_id || bomShort(b as Bom) > 0);
  return (
    <>
      <h3 className="sec">
        المواد المطلوبة للأمر (BOM)
        {short.length > 0 && <span className="pill tone-bad" style={{ marginInlineStart: 8 }}>{short.length} ناقصة</span>}
      </h3>
      {list.length ? (
        <div className="tbl">
          <table>
            <thead>
              <tr><th>المادة</th><th>المرحلة</th><th className="n">المطلوب</th><th className="n">المصروف</th><th className="n">الباقي للصرف</th><th className="n">بالمخزن</th><th>الحالة</th>{canEdit && <th></th>}</tr>
            </thead>
            <tbody>
              {list.map((b) => {
                const left = Math.max(0, Number(b.qty_plan) - Number(b.issued));
                const miss = bomShort(b as Bom);
                const state = !b.material_id ? ["warn", "مو مسجلة بالمخزن"] : left === 0 ? ["ok", "انصرفت"] : miss > 0 ? ["bad", `ناقص ${num(miss)}`] : ["info", "متوفرة"];
                return (
                  <tr key={b.id}>
                    <td>{b.material_name ?? b.description}{b.note && <span className="meta"> · {b.note}</span>}</td>
                    <td className="meta">{b.stage_id ? sName.get(b.stage_id) : ""}</td>
                    <td className="n num">{num(b.qty_plan)} {b.unit}</td>
                    <td className="n num">{num(b.issued)}</td>
                    <td className="n num">{num(left)}</td>
                    <td className="n num">{b.material_id ? num(b.on_hand) : "—"}</td>
                    <td><span className={`pill tone-${state[0]}`}>{state[1]}</span></td>
                    {canEdit && (
                      <td>
                        <form action={deleteBomLine}>
                          <input type="hidden" name="order_id" value={orderId} />
                          <input type="hidden" name="id" value={b.id} />
                          <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                        </form>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="meta">سجّل المواد اللي يحتاجها الأمر (ألواح، مقاطع، فلنجات، سلك لحام...) حتى تعرف الناقص قبل ما يبدي الشغل.</p>
      )}
      {short.length > 0 && <Link className="btn ghost sm" href={`/stock/requests/new?order=${orderId}`}>طلب المواد الناقصة</Link>}
      {canEdit && (
        <form action={addBomLine} className="row panel" style={{ marginTop: 8, gap: 6 }}>
          <input type="hidden" name="order_id" value={orderId} />
          <select name="material_id" aria-label="المادة" style={{ flex: "2 1 200px", width: "auto" }}>
            <option value="">مادة من المخزن…</option>
            {(mats ?? []).map((m) => <option key={m.id} value={m.id}>{m.name} ({num(m.qty)} {m.unit})</option>)}
          </select>
          <input name="description" placeholder="أو وصف مادة مو بالمخزن" aria-label="وصف" style={{ flex: "1 1 160px", width: "auto" }} />
          <input name="qty_plan" type="number" step="any" min="0" placeholder="الكمية" aria-label="الكمية" style={{ width: 90 }} required />
          <input name="unit" placeholder="الوحدة" aria-label="الوحدة" style={{ width: 70 }} />
          <select name="stage_id" aria-label="المرحلة" style={{ width: 130 }}>
            <option value="">لكل الأمر</option>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button className="btn ghost" type="submit">+ إضافة</button>
        </form>
      )}
    </>
  );
}

// تفاصيل المرحلة: التعليمات، قائمة الفحص، المؤقت، الكميات، سجل الوقت
export function StageMore({ s, orderId, orderQty, logs, workers, wName, canEdit, canWork }: { s: Stage; orderId: string; orderQty: number | null; logs: Log[]; workers: W[]; wName: Map<string, string>; canEdit: boolean; canWork: boolean }) {
  const back = `/orders/${orderId}`;
  const checks = checklistOf(s.checklist);
  const open = logs.filter((l) => !l.ended_at);
  const work = logs.filter((l) => l.kind !== "down").reduce((a, l) => a + Number(l.minutes ?? 0), 0);
  const down = logs.filter((l) => l.kind === "down").reduce((a, l) => a + Number(l.minutes ?? 0), 0);
  return (
    <details className="stage-more">
      <summary className="meta">
        التفاصيل
        {checks.length > 0 && <> · فحص <span className="num">{checks.filter((c) => c.ok).length}/{checks.length}</span></>}
        {(s.qty_done > 0 || s.qty_rejected > 0) && <> · منجز <span className="num">{num(s.qty_done)}{orderQty ? `/${num(orderQty)}` : ""}</span>{s.qty_rejected > 0 && <> · مرفوض <span className="num neg">{num(s.qty_rejected)}</span></>}</>}
        {(work > 0 || s.plan_hours) && <> · الوقت <span className="num">{fmtMin(work)}</span>{s.plan_hours ? <> من <span className="num">{num(s.plan_hours)} س</span></> : null}</>}
        {down > 0 && <> · توقف <span className="num neg">{fmtMin(down)}</span></>}
        {open.length > 0 && <span className="pill tone-warn" style={{ marginInlineStart: 6 }}>⏱ شغال {open.length}</span>}
      </summary>
      <div className="stage-body">
        {s.instructions && <div className="instr">{s.instructions}</div>}
        {checks.length > 0 && (
          <ul className="checklist">
            {checks.map((c, i) => (
              <li key={i}>
                {canWork ? (
                  <form action={toggleCheck}>
                    <input type="hidden" name="stage_id" value={s.id} />
                    <input type="hidden" name="back" value={back} />
                    <input type="hidden" name="i" value={i} />
                    <button type="submit" className={`chk${c.ok ? " on" : ""}`} aria-pressed={c.ok}>{c.ok ? "☑" : "☐"} {c.t}</button>
                  </form>
                ) : <span>{c.ok ? "☑" : "☐"} {c.t}</span>}
              </li>
            ))}
          </ul>
        )}

        {canWork && (
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {open.map((l) => (
              <form key={l.id} action={stopTimer} className="row timer-box" style={{ gap: 6 }}>
                <input type="hidden" name="log_id" value={l.id} />
                <input type="hidden" name="back" value={back} />
                <span className={`pill tone-${LOG_KIND[l.kind]?.tone}`}>{LOG_KIND[l.kind]?.label}{l.reason ? `: ${l.reason}` : ""}</span>
                <span>{l.worker_id ? wName.get(l.worker_id) : ""}</span>
                <Elapsed since={l.started_at} />
                <input name="qty_done" type="number" step="any" min="0" placeholder="+ منجز" aria-label="كمية منجزة" style={{ width: 80 }} />
                <input name="qty_rejected" type="number" step="any" min="0" placeholder="مرفوض" aria-label="كمية مرفوضة" style={{ width: 76 }} />
                <button className="btn sm" type="submit">⏹ إيقاف</button>
              </form>
            ))}
            {s.status !== "done" && (
              <form action={startTimer} className="row" style={{ gap: 6 }}>
                <input type="hidden" name="stage_id" value={s.id} />
                <input type="hidden" name="back" value={back} />
                <select name="worker_id" aria-label="العامل" style={{ width: 130 }} required>
                  <option value="">العامل…</option>
                  {workers.map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
                </select>
                <select name="kind" aria-label="النوع" style={{ width: 90 }}>
                  {Object.entries(LOG_KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
                <select name="reason" aria-label="سبب التوقف" style={{ width: 140 }}>
                  <option value="">سبب التوقف (إذا توقف)</option>
                  {DOWN_REASONS.map((r) => <option key={r}>{r}</option>)}
                </select>
                <button className="btn ghost sm" type="submit">▶ بدء المؤقت</button>
              </form>
            )}
          </div>
        )}

        {logs.length > 0 && (
          <div className="tbl" style={{ marginTop: 8 }}>
            <table>
              <thead><tr><th>العامل</th><th>النوع</th><th>البداية</th><th className="n">المدة</th><th>ملاحظة</th>{canEdit && <th></th>}</tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td>{l.worker_id ? wName.get(l.worker_id) : "—"}</td>
                    <td><span className={`pill tone-${LOG_KIND[l.kind]?.tone}`}>{LOG_KIND[l.kind]?.label}</span>{l.reason && <span className="meta"> {l.reason}</span>}</td>
                    <td className="num">{new Date(l.started_at).toLocaleString("en-GB", { timeZone: "Asia/Baghdad", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                    <td className="n num">{l.ended_at ? fmtMin(l.minutes) : <Elapsed since={l.started_at} />}</td>
                    <td className="meta">{l.note}</td>
                    {canEdit && (
                      <td>
                        <form action={deleteTimeLog}>
                          <input type="hidden" name="id" value={l.id} />
                          <input type="hidden" name="back" value={back} />
                          <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                        </form>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {canEdit && (
          <details style={{ marginTop: 8 }}>
            <summary className="meta">تعديل التعليمات وقائمة الفحص · تسجيل وقت يدوي</summary>
            <form action={saveStageDetails} className="fields" style={{ marginTop: 8 }}>
              <input type="hidden" name="stage_id" value={s.id} />
              <input type="hidden" name="back" value={back} />
              <label className="full">تعليمات العمل<textarea name="instructions" defaultValue={s.instructions ?? ""} rows={2} /></label>
              <label className="full">قائمة الفحص (بند بكل سطر)<textarea name="checklist" defaultValue={checks.map((c) => c.t).join("\n")} rows={3} /></label>
              <label>الساعات المخططة<input name="plan_hours" type="number" step="0.25" min="0" defaultValue={s.plan_hours ?? ""} /></label>
              <div className="actions full" style={{ marginTop: 0 }}><button className="btn ghost sm" type="submit">حفظ</button></div>
            </form>
            <form action={addTimeLog} className="row" style={{ gap: 6, marginTop: 6 }}>
              <input type="hidden" name="stage_id" value={s.id} />
              <input type="hidden" name="back" value={back} />
              <select name="worker_id" aria-label="العامل" style={{ width: 130 }}>
                <option value="">العامل…</option>
                {workers.map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
              </select>
              <select name="kind" aria-label="النوع" style={{ width: 90 }}>
                {Object.entries(LOG_KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <input name="day" type="date" aria-label="اليوم" style={{ width: 140 }} />
              <input name="minutes" type="number" min="1" placeholder="دقائق" aria-label="المدة بالدقائق" style={{ width: 80 }} />
              <button className="btn ghost sm" type="submit">+ وقت</button>
            </form>
          </details>
        )}
      </div>
    </details>
  );
}
