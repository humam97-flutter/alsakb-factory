import { Elapsed } from "@/components/elapsed";
import { num, STAGE_STATUS } from "@/lib/labels";
import { checklistOf, DOWN_REASONS, LOG_KIND } from "@/lib/production";
import { floorUpdate } from "../production/planning-actions";
import { reportQty, startTimer, stopTimer, toggleCheck } from "../production/wo-actions";

export type OpenLog = { id: string; stage_id: string; worker_id: string | null; kind: string; reason: string | null; started_at: string };
export type FloorStage = {
  id: string; name: string; status: string; progress: number; plan_start: string | null; plan_end: string | null; center?: string | null; color?: string;
  instructions?: string | null; checklist?: unknown; qty_done?: number; qty_rejected?: number;
  order?: { id: string; no: number; product: string; client: string | null; qty?: number | null } | null;
};

// بطاقة مرحلة بأزرار كبيرة للتابلت: مؤقت العامل، التوقف بسبب، الكمية، وقائمة الفحص
export function FloorCard({ s, back, today, canEdit, worker, logs = [], wName }: { s: FloorStage; back: string; today: string; canEdit: boolean; worker?: string | null; logs?: OpenLog[]; wName?: Map<string, string> }) {
  const p = s.status === "done" ? 100 : s.progress;
  const late = s.status !== "done" && s.plan_end && s.plan_end < today;
  const checks = checklistOf(s.checklist);
  const mine = logs.find((l) => l.worker_id === worker);
  const Hidden = () => (
    <>
      <input type="hidden" name="stage_id" value={s.id} />
      <input type="hidden" name="back" value={back} />
    </>
  );
  const Btn = ({ act, label, cls }: { act: string; label: string; cls?: string }) => (
    <form action={floorUpdate}>
      <Hidden />
      <input type="hidden" name="act" value={act} />
      <button className={`btn ${cls ?? "ghost"}`} type="submit">{label}</button>
    </form>
  );
  const Start = ({ kind, reason, label, cls }: { kind: string; reason?: string; label: string; cls?: string }) => (
    <form action={startTimer}>
      <Hidden />
      <input type="hidden" name="worker_id" value={worker ?? ""} />
      <input type="hidden" name="kind" value={kind} />
      {reason && <input type="hidden" name="reason" value={reason} />}
      <button className={`btn ${cls ?? "ghost"}`} type="submit">{label}</button>
    </form>
  );
  const total = Number(s.order?.qty ?? 0);
  return (
    <div className="floor-card" style={{ ["--c" as string]: s.color ?? "var(--muted)" }}>
      <div className="row between">
        {s.order?.product ? <b className="num">#{s.order.no}</b> : <span />}
        <span className={`pill tone-${late ? "bad" : STAGE_STATUS[s.status]?.tone}`}>{late ? "متأخرة" : STAGE_STATUS[s.status]?.label}</span>
      </div>
      {s.order?.product ? <div className="fc-product">{s.order.product}</div> : null}
      {s.order?.client ? <div className="meta">{s.order.client}</div> : null}
      <div className="fc-stage">{s.name}</div>
      {s.center ? <div className="meta">{s.center}</div> : null}
      {s.plan_start ? <div className="meta num">{s.plan_start} ← {s.plan_end}</div> : null}
      <div className="fc-prog"><div className="prog"><i style={{ width: `${p}%` }} /></div><b className="num">{p}%</b></div>
      {(Number(s.qty_done ?? 0) > 0 || total > 0) && (
        <div className="meta">منجز <b className="num">{num(s.qty_done ?? 0)}{total ? ` / ${num(total)}` : ""}</b>{Number(s.qty_rejected ?? 0) > 0 && <> · مرفوض <b className="num neg">{num(s.qty_rejected)}</b></>}</div>
      )}
      {s.instructions && <div className="instr">{s.instructions}</div>}

      {logs.map((l) => (
        <div key={l.id} className="fc-timer">
          <span>⏱</span>
          <span className="meta">{l.worker_id ? wName?.get(l.worker_id) : ""}{l.kind !== "work" ? ` · ${LOG_KIND[l.kind]?.label}${l.reason ? `: ${l.reason}` : ""}` : ""}</span>
          <Elapsed since={l.started_at} />
        </div>
      ))}

      {canEdit && checks.length > 0 && (
        <ul className="checklist">
          {checks.map((c, i) => (
            <li key={i}>
              <form action={toggleCheck}>
                <Hidden />
                <input type="hidden" name="i" value={i} />
                <button type="submit" className={`chk${c.ok ? " on" : ""}`} aria-pressed={c.ok}>{c.ok ? "☑" : "☐"} {c.t}</button>
              </form>
            </li>
          ))}
        </ul>
      )}

      {canEdit && worker && s.status !== "done" && (
        mine ? (
          <form action={stopTimer} className="fc-btns" style={{ flexWrap: "wrap" }}>
            <input type="hidden" name="log_id" value={mine.id} />
            <input type="hidden" name="back" value={back} />
            <input name="qty_done" type="number" step="any" min="0" placeholder="+ كمية منجزة" aria-label="كمية منجزة" style={{ flex: "1 1 45%", minHeight: 44, fontSize: 16 }} />
            <input name="qty_rejected" type="number" step="any" min="0" placeholder="مرفوض" aria-label="كمية مرفوضة" style={{ flex: "1 1 30%", minHeight: 44, fontSize: 16 }} />
            <button className="btn ghost" type="submit" name="finish" value="no">⏸ إيقاف</button>
            <button className="btn" type="submit" name="finish" value="yes">✓ خلصت</button>
          </form>
        ) : (
          <>
            <div className="fc-btns">
              <Start kind="work" label="▶ ابدأ الشغل" cls="" />
              <Start kind="setup" label="🔧 تهيئة" />
            </div>
            <details>
              <summary className="meta" style={{ cursor: "pointer" }}>⛔ توقف بسبب…</summary>
              <div className="checklist" style={{ marginTop: 6 }}>
                {DOWN_REASONS.map((r) => (
                  <form key={r} action={startTimer}>
                    <Hidden />
                    <input type="hidden" name="worker_id" value={worker} />
                    <input type="hidden" name="kind" value="down" />
                    <input type="hidden" name="reason" value={r} />
                    <button className="chk" type="submit">{r}</button>
                  </form>
                ))}
              </div>
            </details>
          </>
        )
      )}

      {canEdit && !worker && (
        <div className="fc-btns">
          {s.status === "waiting" && <Btn act="start" label="▶ بدأت" cls="" />}
          {s.status === "working" && <Btn act="plus" label="+25%" />}
          {s.status !== "done" && <Btn act="done" label="✓ خلصت" cls={s.status === "waiting" ? "ghost" : ""} />}
        </div>
      )}
      {canEdit && worker && s.status !== "done" && !mine && total > 0 && (
        <form action={reportQty} className="row" style={{ gap: 6 }}>
          <Hidden />
          <input name="qty_done" type="number" step="any" min="0" placeholder="+ منجز" aria-label="كمية منجزة" style={{ flex: 1 }} />
          <button className="btn ghost sm" type="submit">سجّل</button>
        </form>
      )}
      {canEdit && s.status === "done" && <div className="fc-btns"><Btn act="undo" label="↺ تراجع" /></div>}
    </div>
  );
}
