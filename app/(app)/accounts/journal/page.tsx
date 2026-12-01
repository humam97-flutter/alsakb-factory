import Link from "next/link";
import { Alert, type PageProps } from "@/components/ui";
import { monthStart, SRC } from "@/lib/gl";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { deleteJournal } from "../gl-actions";

type Line = { day: string; src: string; src_id: string; ref: string; memo: string; account: string; party: string | null; currency: string; amount: number; amount_iqd: number };

// دفتر اليومية: كل القيود (التلقائية واليدوية) بترتيب التاريخ
export default async function JournalPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : monthStart(to);
  const src = sp.src && SRC[sp.src] ? sp.src : "";
  const db = await supabase();
  let q = db.from("gl_lines").select("day, src, src_id, ref, memo, account, party, currency, amount, amount_iqd").gte("day", from).lte("day", to);
  if (src) q = q.eq("src", src);
  const [{ data, error }, { data: accounts }] = await Promise.all([
    q.order("day", { ascending: false }).order("src").order("ref").limit(1000),
    db.from("gl_accounts").select("code, name"),
  ]);
  if (error) return <div className="alert">شغّل ملف قاعدة البيانات 0026 بالأول. ({error.message})</div>;
  const name = new Map((accounts ?? []).map((a) => [a.code, a.name]));
  const groups = new Map<string, Line[]>();
  for (const l of (data ?? []) as Line[]) {
    const k = `${l.day}|${l.src}|${l.src_id}|${l.ref}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(l);
  }
  // المدين بالأول
  for (const g of groups.values()) g.sort((a, b) => Number(b.amount) - Number(a.amount));
  const { data: manual } = src === "" || src === "journal"
    ? await db.from("journal_entries").select("id").gte("day", from).lte("day", to)
    : { data: [] };
  const manualIds = new Set((manual ?? []).map((m) => m.id));

  return (
    <>
      <Alert error={sp.error} ok={sp.ok} />
      <form className="bar" method="get">
        <h2>دفتر اليومية</h2>
        <label className="row" style={{ gap: 6 }}>من <input type="date" name="from" defaultValue={from} style={{ maxWidth: 160 }} /></label>
        <label className="row" style={{ gap: 6 }}>إلى <input type="date" name="to" defaultValue={to} style={{ maxWidth: 160 }} /></label>
        <select name="src" defaultValue={src} aria-label="النوع" style={{ maxWidth: 180 }}>
          <option value="">كل القيود</option>
          {Object.entries(SRC).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <button className="btn ghost sm" type="submit">عرض</button>
        <Link className="btn sm" href="/accounts/journal/new">+ قيد يدوي</Link>
        <Link className="btn ghost sm" href={`/accounts/ledger?from=${from}&to=${to}`}>ميزان المراجعة</Link>
      </form>
      {!groups.size ? (
        <div className="empty">ماكو قيود بهاي الفترة.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead><tr><th>الحساب</th><th>الطرف</th><th className="n">بالدولار</th><th className="n">مدين</th><th className="n">دائن</th></tr></thead>
            <tbody>
              {[...groups.entries()].map(([k, ls]) => {
                const h = ls[0];
                const s = SRC[h.src];
                return [
                  <tr key={k}>
                    <td colSpan={5} style={{ background: "var(--line-2)", whiteSpace: "normal" }}>
                      <span className="num">{h.day}</span> · <b>{s?.href ? <Link href={s.href(h.src_id)}>{h.ref}</Link> : h.ref}</b>
                      <span className="meta"> · {s?.label}{h.memo ? ` · ${h.memo}` : ""}</span>
                      {h.src === "journal" && manualIds.has(h.src_id) && (
                        <form action={deleteJournal} style={{ display: "inline", marginInlineStart: 8 }}>
                          <input type="hidden" name="id" value={h.src_id} />
                          <button className="btn ghost sm" type="submit" data-confirm="تحذف هذا القيد؟">حذف</button>
                        </form>
                      )}
                    </td>
                  </tr>,
                  ...ls.map((l, i) => (
                    <tr key={k + i}>
                      <td style={{ paddingInlineStart: Number(l.amount) < 0 ? 28 : undefined }}>
                        <Link href={`/accounts/ledger/${l.account}?from=${from}&to=${to}`}>{l.account} · {name.get(l.account) ?? ""}</Link>
                      </td>
                      <td>{l.party ?? ""}</td>
                      <td className="n num">{l.currency === "USD" ? money(Math.abs(l.amount), "USD") : ""}</td>
                      <td className="n num">{Number(l.amount_iqd) > 0 ? money(l.amount_iqd) : ""}</td>
                      <td className="n num">{Number(l.amount_iqd) < 0 ? money(-l.amount_iqd) : ""}</td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      {(data ?? []).length >= 1000 && <p className="meta">تطلع أول 1000 سطر بس. قصّر الفترة.</p>}
      <p className="meta">القيود التلقائية تتعدل وحدها لما تعدل الحركة الأصلية (الفاتورة، القبض، المصروف...)، فتعديلها يصير من صفحتها. القيد اليدوي للتسويات بس، مثل الإيجار المستحق أو تصحيح رصيد.</p>
    </>
  );
}
