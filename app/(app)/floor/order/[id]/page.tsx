import { notFound } from "next/navigation";
import { Alert, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { num, today } from "@/lib/labels";
import { centerColor, weightProgress } from "@/lib/planning";
import { supabase } from "@/lib/supabase/server";
import { FloorCard, type OpenLog } from "../../card";

// يفتح من QR ورقة الشغل: مراحل الأمر بأزرار كبيرة
export default async function FloorOrderPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const [{ data: o }, { data: stages }, { data: centers }, { data: workers }, { data: openLogs }, { data: prof }] = await Promise.all([
    db.from("work_orders").select("id, no, product, client, due_date, weight_kg, qty").eq("id", id).maybeSingle(),
    db.from("work_order_stages").select("id, name, status, progress, plan_start, plan_end, work_center_id, weight_pct, instructions, checklist, qty_done, qty_rejected").eq("order_id", id).order("position"),
    db.from("work_centers").select("id, name, color"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
    db.from("stage_time_logs").select("id, stage_id, worker_id, kind, reason, started_at").eq("order_id", id).is("ended_at", null),
    db.from("profiles").select("worker_id").eq("id", me.id).maybeSingle(),
  ]);
  const ws = workers ?? [];
  const wName = new Map(ws.map((w) => [w.id, w.full_name]));
  const worker = sp.w && wName.has(sp.w) ? sp.w : ((prof?.worker_id as string | null) ?? null);
  const logsBy = new Map<string, OpenLog[]>();
  for (const l of (openLogs ?? []) as OpenLog[]) logsBy.set(l.stage_id, [...(logsBy.get(l.stage_id) ?? []), l]);
  const back = `/floor/order/${id}` + (sp.w && worker ? `?w=${worker}` : "");
  if (!o) notFound();
  const cmap = new Map((centers ?? []).map((c) => [c.id, c]));
  const prog = weightProgress(stages ?? []);
  const t = today();
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar">
        <h2>#{o.no} · {o.product}</h2>{o.due_date ? <span className="meta num">التسليم {o.due_date}</span> : null}
        <form method="get" className="row fc-worker" style={{ gap: 6 }}>
          <select name="w" defaultValue={worker ?? ""} aria-label="أنا العامل">
            <option value="">اختر اسمك…</option>
            {ws.map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
          </select>
          <button className="btn ghost" type="submit">تم</button>
        </form>
      </div>
      <div className="panel fc-prog" style={{ marginBottom: 12, fontSize: 18 }}>
        <span>الإنجاز</span><div className="prog" style={{ flex: 1, height: 12 }}><i style={{ width: `${prog}%` }} /></div><b className="num">{prog}%</b>
        {o.weight_kg ? <span className="meta num">{num(Math.round((Number(o.weight_kg) * prog) / 100))} من {num(Number(o.weight_kg))} كغم</span> : null}
      </div>
      <div className="floor-grid">
        {(stages ?? []).map((s) => (
          <FloorCard key={s.id} back={back} today={t} canEdit={can.stages(me.role)} worker={worker} logs={logsBy.get(s.id)} wName={wName}
            s={{ ...s, center: cmap.get(s.work_center_id ?? "")?.name, color: centerColor(cmap.get(s.work_center_id ?? "")?.color), order: { id: o.id, no: o.no, product: "", client: null, qty: o.qty } }} />
        ))}
      </div>
    </>
  );
}
