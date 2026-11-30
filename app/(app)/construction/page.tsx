import Link from "next/link";
import { Alert, Pill, type PageProps } from "@/components/ui";
import { BUILD_STATUS, money } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { ProjectForm } from "./project-form";

export default async function ConstructionPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const db = await supabase();
  const [{ data: projects, error }, { data: totals }] = await Promise.all([
    db.from("build_projects").select("*").order("no", { ascending: false }),
    db.from("build_totals").select("*"),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0021 بالأول. ({error.message})</div>;
  const tot = new Map((totals ?? []).map((t) => [t.project_id, t]));
  const sum = (c: string, open: boolean) =>
    (projects ?? []).filter((p) => p.currency === c && (p.status !== "done") === open).reduce((s, p) => s + Number(tot.get(p.id)?.spent ?? 0), 0);
  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <div className="bar"><h2>حسابات البناء</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>
        بناء المعمل نفسه (هنكر، مكاتب، أرضيات، سور...). المصاريف تطلع من الصندوق بس ما تنحسب مصروف بالتقرير الشهري، لأنها مو كلفة شغل.
        لما يخلص البناء حوّله أصل «مباني» حتى ينحسب اندثاره على السنين.
      </p>
      <div className="kpis">
        <div className="kpi"><b>{money(sum("IQD", true))}</b><span>مصروف بالمشاريع الشغالة</span></div>
        <div className="kpi"><b>{money(sum("IQD", false))}</b><span>مصروف بالمشاريع اللي خلصت</span></div>
        <div className="kpi"><b>{(projects ?? []).filter((p) => p.status !== "done").length}</b><span>مشاريع شغالة</span></div>
      </div>
      {!projects?.length ? (
        <div className="empty">ماكو مشاريع بناء. ضيف أول مشروع من تحت.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>الحالة</th><th>رقم</th><th>المشروع</th><th>المقاول</th><th className="n">الميزانية</th><th className="n">المصروف</th><th className="n">الباقي</th></tr></thead>
            <tbody>
              {projects.map((p) => {
                const spent = Number(tot.get(p.id)?.spent ?? 0);
                const left = p.budget !== null ? Number(p.budget) - spent : null;
                return (
                  <tr key={p.id}>
                    <td><Pill map={BUILD_STATUS} value={p.status} /></td>
                    <td className="num">{p.no}</td>
                    <td><Link href={`/construction/${p.id}`}>{p.name}</Link></td>
                    <td>{p.contractor}</td>
                    <td className="n num">{p.budget !== null ? money(p.budget, p.currency) : "—"}</td>
                    <td className="n num">{money(spent, p.currency)}</td>
                    <td className={`n num ${left !== null && left < 0 ? "neg" : ""}`}>{left !== null ? money(left, p.currency) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="sec">مشروع بناء جديد</h3>
      <ProjectForm p={null} />
    </>
  );
}
