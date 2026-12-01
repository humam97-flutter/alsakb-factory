import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { Letterhead, Signatures } from "@/components/letterhead";
import { PrintButton } from "@/components/print-button";
import { type IdPageProps } from "@/components/ui";
import { getBrand } from "@/lib/brand";
import { DOC_KIND, DOC_STATUS, fileSize, money, num, ORDER_STATUS, today } from "@/lib/labels";
import { summarize } from "@/lib/project-summary";
import { GUARANTEE_KIND, GUARANTEE_STATUS, MILESTONE_KIND, PROJECT_STATUS, retentionHeld } from "@/lib/projects";
import { supabase } from "@/lib/supabase/server";

type FileRow = { name: string; size: number | null; where: string };

// ملف المشروع: كل تفاصيله بورقة وحدة للأرشيف المكتبي
export default async function ProjectFilePage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const withProfit = sp.profit === "1";
  const db = await supabase();
  const [{ data: p }, { data: orders }, { data: ms }, { data: gs }, { data: invs }, brand] = await Promise.all([
    db.from("projects").select("*, customer:customers(name, phone, address)").eq("id", id).maybeSingle(),
    db.from("work_orders").select("id, no, product, qty, unit, status, start_date, due_date, po_no, drawing_ref, weight_kg").eq("project_id", id).order("no"),
    db.from("project_milestones").select("*").eq("project_id", id).order("position"),
    db.from("guarantees").select("*").eq("project_id", id).order("expires_on"),
    db.from("invoices").select("id, no, day, due_date, currency, cancelled").eq("project_id", id).order("day"),
    getBrand(),
  ]);
  if (!p) notFound();
  const orderIds = (orders ?? []).map((o) => o.id);
  const invIds = (invs ?? []).map((i) => i.id);
  const docOr = [`project_id.eq.${id}`, ...(orderIds.length ? [`order_id.in.(${orderIds.join(",")})`] : [])].join(",");
  const [{ data: drws }, { data: docs }, { data: tots }, { data: oFiles }] = await Promise.all([
    orderIds.length ? db.from("drawings").select("id, no, title, customer_ref, file_name, order_id").in("order_id", orderIds).order("no") : Promise.resolve({ data: [] as any[] }),
    db.from("documents").select("id, ref_no, doc_date, kind, subject, party, status").or(docOr).order("doc_date"),
    invIds.length ? db.from("invoice_totals").select("invoice_id, total, paid, balance").in("invoice_id", invIds) : Promise.resolve({ data: [] as any[] }),
    orderIds.length ? db.from("order_files").select("name, size, order_id").in("order_id", orderIds).order("created_at") : Promise.resolve({ data: [] as any[] }),
  ]);
  const docIds = (docs ?? []).map((d) => d.id);
  const { data: dFiles } = docIds.length ? await db.from("document_files").select("name, size, document_id").in("document_id", docIds).order("created_at") : { data: [] as any[] };
  const s = withProfit ? (await summarize(db, [p])).get(p.id)! : null;

  const cur = p.currency;
  const cust = p.customer as { name: string; phone: string | null; address: string | null } | null;
  const oNo = new Map((orders ?? []).map((o) => [o.id, o.no]));
  const dRef = new Map((docs ?? []).map((d) => [d.id, d.ref_no]));
  const tot = new Map((tots ?? []).map((t: any) => [t.invoice_id, t]));
  const liveInvs = (invs ?? []).filter((i) => !i.cancelled);
  const invSum = liveInvs.reduce((a, i) => a + Number(tot.get(i.id)?.total ?? 0), 0);
  const paidSum = liveInvs.reduce((a, i) => a + Number(tot.get(i.id)?.paid ?? 0), 0);
  const held = retentionHeld(p, ms ?? []);
  const files: FileRow[] = [
    ...(oFiles ?? []).map((f: any) => ({ name: f.name, size: f.size, where: `أمر #${oNo.get(f.order_id)}` })),
    ...(dFiles ?? []).map((f: any) => ({ name: f.name, size: f.size, where: `كتاب ${dRef.get(f.document_id)}` })),
  ];
  const info: [string, React.ReactNode][] = [
    ["الزبون", cust?.name],
    ["هاتف الزبون", cust?.phone && <span className="num" key="ph">{cust.phone}</span>],
    ["عنوان الزبون", cust?.address],
    ["رقم العقد", p.contract_no && <span className="num" key="c">{p.contract_no}</span>],
    ["رقم طلب الزبون", p.po_no && <span className="num" key="po">{p.po_no}</span>],
    ["قيمة العقد", <span className="num" key="v">{money(p.contract_value, cur)}</span>],
    ["تاريخ البدء", p.start_date && <span className="num" key="s">{p.start_date}</span>],
    ["تاريخ الإنجاز", p.end_date && <span className="num" key="e">{p.end_date}</span>],
    ["الحالة", PROJECT_STATUS[p.status]?.label],
    ["مدير المشروع", p.manager],
    ["المحتجز", `${num(p.retention_pct)}%`],
    ["السلفة", Number(p.advance_pct) ? `${num(p.advance_pct)}%` : null],
  ];
  let sec = 0;
  const H = ({ children, brk }: { children: React.ReactNode; brk?: boolean }) => <h3 className={`pf-h${brk ? " brk" : ""}`}>{++sec}. {children}</h3>;
  const none = <p className="meta">لا يوجد.</p>;

  return (
    <div className="paper pfile">
      <div className="noprint actions" style={{ marginTop: 0, marginBottom: 16, paddingTop: 0, borderTop: 0 }}>
        <PrintButton />
        <Link className="btn ghost" href={withProfit ? `/projects/${id}/print` : `/projects/${id}/print?profit=1`}>
          {withProfit ? "بدون الكلفة والربح" : "مع الكلفة والربح"}
        </Link>
        <Link className="btn ghost" href={`/projects/${id}`}>رجوع للمشروع</Link>
      </div>
      <Letterhead brand={brand} title="ملف مشروع" info={[["رقم المشروع", `#${p.no}`], ["تاريخ الطباعة", today()]]} />
      <h2 className="pf-title">{p.name}</h2>

      <H>معلومات المشروع</H>
      <table>
        <tbody>
          {info.filter(([, v]) => v).reduce<[string, React.ReactNode][][]>((rows, x, i) => (i % 2 ? rows[rows.length - 1].push(x) : rows.push([x]), rows), []).map((r) => (
            <tr key={r[0][0]}>
              {r.map(([l, v]) => <Fragment key={l}><th>{l}</th><td>{v}</td></Fragment>)}
              {r.length === 1 && <><th /><td /></>}
            </tr>
          ))}
        </tbody>
      </table>
      {p.notes && <p style={{ whiteSpace: "pre-wrap" }}>ملاحظات: {p.notes}</p>}

      <H>أوامر العمل</H>
      {orders?.length ? (
        <table>
          <thead><tr><th>الأمر</th><th>المنتج</th><th className="n">الكمية</th><th className="n">الوزن</th><th>طلب الزبون</th><th>رقم الخريطة</th><th>التسليم</th><th>الحالة</th></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="num">#{o.no}</td>
                <td style={{ whiteSpace: "normal" }}>{o.product}</td>
                <td className="n">{o.qty ? <><span className="num">{num(o.qty)}</span> {o.unit ?? ""}</> : "—"}</td>
                <td className="n">{o.weight_kg ? <><span className="num">{num(o.weight_kg)}</span> كغم</> : "—"}</td>
                <td className="num">{o.po_no ?? "—"}</td>
                <td className="num">{o.drawing_ref ?? "—"}</td>
                <td className="num">{o.due_date ?? "—"}</td>
                <td>{ORDER_STATUS[o.status]?.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : none}

      <H>المخططات</H>
      {drws?.length ? (
        <table>
          <thead><tr><th>رقمنا</th><th>العنوان</th><th>رقم خريطة الزبون</th><th>الملف</th><th>أمر العمل</th></tr></thead>
          <tbody>
            {drws.map((w: any) => (
              <tr key={w.id}><td className="num">م{w.no}</td><td>{w.title}</td><td className="num">{w.customer_ref ?? "—"}</td><td className="num">{w.file_name ?? "—"}</td><td className="num">#{oNo.get(w.order_id)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : none}

      <H brk>الكتب والمراسلات</H>
      {docs?.length ? (
        <table>
          <thead><tr><th>العدد</th><th>التاريخ</th><th>النوع</th><th>الموضوع</th><th>الجهة</th><th>الحالة</th></tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td className="num">{d.ref_no}</td><td className="num">{d.doc_date}</td><td>{DOC_KIND[d.kind]?.label}</td>
                <td style={{ whiteSpace: "normal" }}>{d.subject}</td><td style={{ whiteSpace: "normal" }}>{d.party ?? ""}</td><td>{DOC_STATUS[d.status]?.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : none}

      <H>جدول الدفعات</H>
      {ms?.length ? (
        <table>
          <thead><tr><th>#</th><th>الدفعة</th><th>النوع</th><th className="n">النسبة</th><th className="n">المبلغ</th><th>الاستحقاق</th><th>الفاتورة</th></tr></thead>
          <tbody>
            {ms.map((m) => (
              <tr key={m.id}>
                <td className="num">{m.position}</td><td>{m.name}</td><td>{MILESTONE_KIND[m.kind]}</td>
                <td className="n num">{num(m.pct)}%</td>
                <td className="n num">{money((Number(p.contract_value) * Number(m.pct)) / 100, cur)}</td>
                <td>{m.order_id ? <>إنجاز أمر <span className="num">#{oNo.get(m.order_id)}</span> {m.trigger_progress != null && <span className="num">{m.trigger_progress}%</span>}</> : <span className="num">{m.due_date ?? "—"}</span>}</td>
                <td>{m.invoice_id ? <span className="num">#{liveInvs.find((i) => i.id === m.invoice_id)?.no ?? "—"}</span> : "لم تُفوتر"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : none}

      <H>الفواتير والمقبوضات</H>
      {liveInvs.length ? (
        <table>
          <thead><tr><th>الفاتورة</th><th>التاريخ</th><th>موعد الدفع</th><th className="n">المبلغ</th><th className="n">المقبوض</th><th className="n">الباقي</th></tr></thead>
          <tbody>
            {liveInvs.map((i) => {
              const t = tot.get(i.id);
              return (
                <tr key={i.id}>
                  <td className="num">#{i.no}</td><td className="num">{i.day}</td><td className="num">{i.due_date ?? "—"}</td>
                  <td className="n num">{money(t?.total ?? 0, i.currency)}</td><td className="n num">{money(t?.paid ?? 0, i.currency)}</td><td className="n num">{money(t?.balance ?? 0, i.currency)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={3}><b>المجموع</b></td><td className="n num"><b>{money(invSum, cur)}</b></td><td className="n num"><b>{money(paidSum, cur)}</b></td><td className="n num"><b>{money(invSum - paidSum, cur)}</b></td></tr>
          </tfoot>
        </table>
      ) : none}
      {held > 0 && <p>المحتجز لدى الزبون لحد الآن: <span className="num">{money(held, cur)}</span></p>}

      <H>خطابات الضمان والكفالات</H>
      {gs?.length ? (
        <table>
          <thead><tr><th>النوع</th><th>المصرف</th><th>الرقم</th><th className="n">المبلغ</th><th>الإصدار</th><th>الانتهاء</th><th>الحالة</th></tr></thead>
          <tbody>
            {gs.map((g) => (
              <tr key={g.id}>
                <td>{GUARANTEE_KIND[g.kind]}</td><td>{g.bank ?? ""}</td><td className="num">{g.ref_no ?? ""}</td>
                <td className="n num">{money(g.amount, g.currency)}</td><td className="num">{g.issued_on ?? ""}</td><td className="num">{g.expires_on ?? ""}</td><td>{GUARANTEE_STATUS[g.status]?.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : none}

      {s && (
        <>
          <H brk>الكلفة والربح</H>
          <table>
            <tbody>
              <tr><th>الإنجاز الفعلي (بالوزن)</th><td className="num">{s.progress}%</td><th>الإيراد المكتسب</th><td className="num">{money(s.invoicedGross, cur)}</td></tr>
              <tr><th>الكلفة لحد الآن</th><td className="num">{money(s.cost, cur)}</td><th>عمولات خطابات الضمان</th><td className="num">{money(s.fees, cur)}</td></tr>
              <tr><th>الربح لحد الآن</th><td className="num"><b>{money(s.invoicedGross - s.cost - s.fees, cur)}</b></td><th>الباقي على الزبون</th><td className="num">{money(s.receivable, cur)}</td></tr>
            </tbody>
          </table>
        </>
      )}

      <H>الملفات المرفقة بالنظام</H>
      {files.length ? (
        <table>
          <thead><tr><th>#</th><th>الملف</th><th>مرفق على</th><th className="n">الحجم</th></tr></thead>
          <tbody>
            {files.map((f, i) => (
              <tr key={i}><td className="num">{i + 1}</td><td style={{ whiteSpace: "normal" }}><bdi>{f.name}</bdi></td><td>{f.where}</td><td className="n num">{f.size ? fileSize(f.size) : ""}</td></tr>
            ))}
          </tbody>
        </table>
      ) : none}

      <Signatures names={["أعدّه", "دقّقه", "المدير"]} manager={brand.manager_name} />
      {brand.footer && <div className="paper-foot">{brand.footer}</div>}
    </div>
  );
}
