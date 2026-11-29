import Link from "next/link";
import type { PageProps } from "@/components/ui";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

const BUCKETS = [
  { key: "cur", label: "ما استحق بعد" },
  { key: "b30", label: "1 - 30 يوم" },
  { key: "b60", label: "31 - 60" },
  { key: "b90", label: "61 - 90" },
  { key: "old", label: "أكثر من 90" },
] as const;
type B = (typeof BUCKETS)[number]["key"];
const bucket = (late: number): B => (late <= 0 ? "cur" : late <= 30 ? "b30" : late <= 60 ? "b60" : late <= 90 ? "b90" : "old");

type Row = { id: string; name: string; currency: string; total: number; b: Record<B, number>; oldest: number };

function group(items: { pid: string; name: string; currency: string; balance: number; due: string }[]) {
  const now = Date.parse(today());
  const m = new Map<string, Row>();
  for (const it of items) {
    const late = Math.round((now - Date.parse(it.due)) / 864e5);
    const k = it.pid + it.currency;
    const r = m.get(k) ?? { id: it.pid, name: it.name, currency: it.currency, total: 0, b: { cur: 0, b30: 0, b60: 0, b90: 0, old: 0 }, oldest: 0 };
    r.total += it.balance;
    r.b[bucket(late)] += it.balance;
    r.oldest = Math.max(r.oldest, late);
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.oldest - a.oldest || b.total - a.total);
}

function Table({ rows, href }: { rows: Row[]; href: (id: string) => string }) {
  if (!rows.length) return <div className="empty">ماكو مبالغ مفتوحة.</div>;
  const sum = (cur: string, k: B | "total") => rows.filter((r) => r.currency === cur).reduce((s, r) => s + (k === "total" ? r.total : r.b[k]), 0);
  const curs = [...new Set(rows.map((r) => r.currency))];
  return (
    <div className="tbl">
      <table>
        <thead><tr><th>الاسم</th>{BUCKETS.map((b) => <th key={b.key} className="n">{b.label}</th>)}<th className="n">المجموع</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id + r.currency}>
              <td><Link href={href(r.id)}>{r.name}</Link></td>
              {BUCKETS.map((b) => <td key={b.key} className={`n num ${b.key === "old" && r.b.old > 0 ? "neg" : ""}`}>{r.b[b.key] ? money(r.b[b.key], r.currency) : ""}</td>)}
              <td className="n num"><b>{money(r.total, r.currency)}</b></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {curs.map((c) => (
            <tr key={c}><td><b>المجموع ({c === "USD" ? "دولار" : "دينار"})</b></td>{BUCKETS.map((b) => <td key={b.key} className="n num">{money(sum(c, b.key), c)}</td>)}<td className="n num"><b>{money(sum(c, "total"), c)}</b></td></tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
}

// أعمار الديون: كل فاتورة مفتوحة حسب كم يوم فات على استحقاقها (أو تاريخها إذا ما بيها استحقاق)
export default async function AgingPage(_: PageProps) {
  const db = await supabase();
  const [{ data: it }, { data: pt }] = await Promise.all([
    db.from("invoice_totals").select("invoice_id, balance, currency").gt("balance", 0).eq("cancelled", false),
    db.from("purchase_totals").select("invoice_id, balance, currency").gt("balance", 0),
  ]);
  const [{ data: inv }, { data: pur }] = await Promise.all([
    (it ?? []).length ? db.from("invoices").select("id, day, due_date, customer:customers(id, name)").in("id", it!.map((x) => x.invoice_id)) : Promise.resolve({ data: [] }),
    (pt ?? []).length ? db.from("purchase_invoices").select("id, day, due_date, supplier:suppliers(id, name)").in("id", pt!.map((x) => x.invoice_id)) : Promise.resolve({ data: [] }),
  ]);
  type P = { id: string; name: string };
  const invMap = new Map((inv ?? []).map((i) => [i.id, i as unknown as { day: string; due_date: string | null; customer: P }]));
  const purMap = new Map((pur ?? []).map((i) => [i.id, i as unknown as { day: string; due_date: string | null; supplier: P }]));
  const cust = group((it ?? []).filter((x) => invMap.has(x.invoice_id)).map((x) => { const i = invMap.get(x.invoice_id)!; return { pid: i.customer.id, name: i.customer.name, currency: x.currency, balance: Number(x.balance), due: i.due_date ?? i.day }; }));
  const supp = group((pt ?? []).filter((x) => purMap.has(x.invoice_id)).map((x) => { const i = purMap.get(x.invoice_id)!; return { pid: i.supplier.id, name: i.supplier.name, currency: x.currency, balance: Number(x.balance), due: i.due_date ?? i.day }; }));
  return (
    <>
      <div className="bar"><h2>أعمار الديون</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>كل فاتورة باقي عليها مبلغ، موزعة حسب كم يوم فات على تاريخ استحقاقها. الفاتورة بدون استحقاق تنحسب من تاريخها. المبالغ المقبوضة بدون ربط بفاتورة ما تظهر هنا، شوفها بكشف الزبون.</p>
      <h3 className="sec">على الزبائن (مطلوب نقبض)</h3>
      <Table rows={cust} href={(id) => `/sales/customers/${id}`} />
      <h3 className="sec">للموردين (مطلوب نسدد)</h3>
      <Table rows={supp} href={(id) => `/purchases/suppliers/${id}`} />
    </>
  );
}
