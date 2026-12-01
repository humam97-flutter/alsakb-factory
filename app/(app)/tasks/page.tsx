import { Alert, type PageProps } from "@/components/ui";
import { can, getAccess, getMe } from "@/lib/auth";
import { today } from "@/lib/labels";
import { centerColor } from "@/lib/planning";
import { supabase } from "@/lib/supabase/server";
import { FloorCard, type FloorStage } from "../floor/card";

// مهامي: المراحل المسندة للموظف (حسابه مربوط بسجل عامل من صفحة المستخدمين)
export default async function TasksPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const [me, access] = await Promise.all([getMe(), getAccess()]);
  const t = today();
  if (!access.workerId) {
    return (
      <>
        <Alert error={sp.error} ok={sp.ok} />
        <div className="bar"><h2>مهامي</h2></div>
        <div className="empty">حسابك مو مربوط بسجل عامل، فما نعرف شنو المسند إلك. راجع المدير حتى يربطه من صفحة «المستخدمون والصلاحيات».</div>
      </>
    );
  }
  const db = await supabase();
  const since = new Date(Date.now() - 2 * 86400_000).toISOString();
  const [{ data: centers }, { data: open }, { data: done }] = await Promise.all([
    db.from("work_centers").select("id, name, color"),
    db.from("work_order_stages").select("id, name, status, progress, plan_start, plan_end, work_center_id, order:work_orders!inner(id, no, product, client, status)")
      .eq("worker_id", access.workerId).neq("status", "done").in("order.status", ["new", "in_progress", "on_hold"]).order("plan_start", { nullsFirst: false }),
    db.from("work_order_stages").select("id, name, status, progress, plan_start, plan_end, work_center_id, order:work_orders!inner(id, no, product, client, status)")
      .eq("worker_id", access.workerId).eq("status", "done").gte("done_at", since).order("done_at", { ascending: false }).limit(10),
  ]);
  const cmap = new Map((centers ?? []).map((c) => [c.id, c]));
  const shape = (rows: typeof open) =>
    (rows ?? []).map((s) => ({ ...s, center: cmap.get(s.work_center_id ?? "")?.name, color: centerColor(cmap.get(s.work_center_id ?? "")?.color), order: s.order as unknown as FloorStage["order"] })) as FloorStage[];
  const list = shape(open).sort((a, b) => (a.status === "working" ? 0 : 1) - (b.status === "working" ? 0 : 1) || String(a.plan_start).localeCompare(String(b.plan_start)));
  const recent = shape(done);
  const edit = can.stages(me.role);
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>مهامي</h2><span className="meta num">{t}</span></div>
      {list.length ? (
        <div className="floor-grid">{list.map((s) => <FloorCard key={s.id} s={s} back="/tasks" today={t} canEdit={edit} />)}</div>
      ) : <div className="empty">ما عندك مهام مفتوحة هسه.</div>}
      {recent.length > 0 && (
        <>
          <h3 className="sec">خلصتها آخر يومين</h3>
          <div className="floor-grid">{recent.map((s) => <FloorCard key={s.id} s={s} back="/tasks" today={t} canEdit={edit} />)}</div>
        </>
      )}
      <p className="meta">اضغط «بدأت» لما تبدي بالمرحلة و«خلصت» لما تكملها. المرحلة تنسند إلك من صفحة أمر العمل.</p>
    </>
  );
}
