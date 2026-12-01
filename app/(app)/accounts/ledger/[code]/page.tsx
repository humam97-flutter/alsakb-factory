import Link from "next/link";
import { notFound } from "next/navigation";
import { SRC, yearStart } from "@/lib/gl";
import { money, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

type Line = {
  day: string; src: string; src_id: string; ref: string; memo: string; account: string; party_id: string | null; party: string | null;
  currency: string; debit: number; credit: number; amount: number; amount_iqd: number; rate: number;
};

// كشف حساب: كل القيود على حساب واحد (وفروعه) ويا الرصيد المتراكم
export default async function AccountStatementPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { code } = await params;
  const sp = await searchParams;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : yearStart(to);
  const party = sp.party && /^[0-9a-f-]{36}$/.test(sp.party) ? sp.party : null;
  const db = await supabase();
  const { data: acc } = await db.from("gl_accounts").select("*").eq("code", code).maybeSingle();
  if (!acc) notFound();
  let lq = db.from("gl_lines").select("*").like("account", `${code}*`).gte("day", from).lte("day", to);
  if (party) lq = lq.eq("party_id", party);
  const [{ data: lines }, { data: opening }, { data: parties }] = await Promise.all([
    lq.order("day").order("ref").limit(1000),
    db.rpc("gl_opening", { p_account: code, p_party: party, p_before: from }),
    db.from("gl_lines").select("party_id, party").eq("account", code).not("party_id", "is", null).lte("day", to).limit(1000),
  ]);
  const ls = (lines ?? []) as Line[];
  const op = (opening ?? []) as { currency: string; amt: number; iqd: number }[];
  const openIqd = op.reduce((s, o) => s + Number(o.iqd), 0);
  const openUsd = op.filter((o) => o.currency === "USD").reduce((s, o) => s + Number(o.amt), 0);
  const hasUsd = openUsd !== 0 || ls.some((l) => l.currency === "USD");
  const partyList = [...new Map((parties ?? []).map((p) => [p.party_id as string, p.party as string])).entries()].sort((a, b) => (a[1] ?? "").localeCompare(b[1] ?? ""));
  const sign = acc.kind === "asset" || acc.kind === "expense" ? 1 : -1;
  let run = openIqd;
  const D = ls.reduce((s, l) => s + Math.max(Number(l.amount_iqd), 0), 0);
  const C = ls.reduce((s, l) => s + Math.max(-Number(l.amount_iqd), 0), 0);

  return (
    <>
      <form className="bar" method="get">
        <h2>كشف حساب {acc.code} · {acc.name}</h2>
        <label className="row" style={{ gap: 6 }}>من <input type="date" name="from" defaultValue={from} style={{ maxWidth: 160 }} /></label>
        <label className="row" style={{ gap: 6 }}>إلى <input type="date" name="to" defaultValue={to} style={{ maxWidth: 160 }} /></label>
        {partyList.length > 0 && (
          <select name="party" defaultValue={party ?? ""} aria-label="الطرف" style={{ maxWidth: 220 }}>
            <option value="">كل الأطراف</option>
            {partyList.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
        )}
        <button className="btn ghost sm" type="submit">عرض</button>
        <Link className="btn ghost sm" href={`/accounts/ledger?from=${from}&to=${to}`}>ميزان المراجعة</Link>
      </form>
      <div className="kpis">
        <div className="kpi"><b>{money(sign * openIqd)}</b><span>رصيد أول المدة</span></div>
        <div className="kpi"><b>{money(D)}</b><span>مدين</span></div>
        <div className="kpi"><b>{money(C)}</b><span>دائن</span></div>
        <div className="kpi"><b>{money(sign * (openIqd + D - C))}</b><span>الرصيد{hasUsd ? ` (منه ${money(openUsd + ls.filter((l) => l.currency === "USD").reduce((s, l) => s + Number(l.amount), 0), "USD")})` : ""}</span></div>
      </div>
      {!ls.length ? (
        <div className="empty">ماكو قيود على هذا الحساب بهاي الفترة.</div>
      ) : (
        <div className="tbl">
          <table>
            <thead>
              <tr>
                <th>التاريخ</th><th>المستند</th><th>البيان</th><th>الطرف</th>
                {hasUsd && <th className="n">بالدولار</th>}<th className="n">مدين</th><th className="n">دائن</th><th className="n">الرصيد</th>
              </tr>
            </thead>
            <tbody>
              <tr><td colSpan={hasUsd ? 7 : 6} className="meta">رصيد أول المدة</td><td className="n num">{money(sign * openIqd)}</td></tr>
              {ls.map((l, i) => {
                run += Number(l.amount_iqd);
                const s = SRC[l.src];
                return (
                  <tr key={i}>
                    <td className="num">{l.day}</td>
                    <td>{s?.href ? <Link href={s.href(l.src_id)}>{l.ref}</Link> : l.ref}</td>
                    <td style={{ whiteSpace: "normal" }}>{l.memo}{l.account !== code ? <span className="meta"> · {l.account}</span> : null}</td>
                    <td>{l.party ?? ""}</td>
                    {hasUsd && <td className="n num">{l.currency === "USD" ? `${money(l.amount, "USD")} × ${Number(l.rate)}` : ""}</td>}
                    <td className="n num">{Number(l.amount_iqd) > 0 ? money(l.amount_iqd) : ""}</td>
                    <td className="n num">{Number(l.amount_iqd) < 0 ? money(-l.amount_iqd) : ""}</td>
                    <td className={`n num ${sign * run < 0 ? "neg" : ""}`}>{money(sign * run)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {ls.length >= 1000 && <p className="meta">تطلع أول 1000 حركة بس. قصّر الفترة حتى تشوف الباقي.</p>}
      <p className="meta">الرصيد بالدينار، والدولار محوّل بسعر يوم كل حركة. فرق الصرف على الأرصدة المفتوحة يطلع بميزان المراجعة.</p>
    </>
  );
}
