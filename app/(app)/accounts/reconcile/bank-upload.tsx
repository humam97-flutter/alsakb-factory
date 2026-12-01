"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { excelDate, readSheets, type Sheet } from "@/lib/sheet-read";
import { importBankLines, type BankRow } from "../bank-actions";

type Col = "day" | "description" | "ref" | "debit" | "credit" | "amount" | "balance";
const COLS: Record<Col, { label: string; words: RegExp }> = {
  day: { label: "التاريخ", words: /تاريخ|date|value/i },
  description: { label: "البيان", words: /بيان|تفاصيل|وصف|description|details|narrative|particular/i },
  ref: { label: "رقم المرجع", words: /مرجع|رقم|ref|cheque|chq|صك/i },
  debit: { label: "مدين / سحب (طالع)", words: /مدين|سحب|debit|withdraw|dr\b/i },
  credit: { label: "دائن / إيداع (داخل)", words: /دائن|إيداع|ايداع|credit|deposit|cr\b/i },
  amount: { label: "المبلغ (موجب وسالب)", words: /^(المبلغ|مبلغ|amount)$/i },
  balance: { label: "الرصيد", words: /رصيد|balance/i },
};

const AR = "٠١٢٣٤٥٦٧٨٩";
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));
function num(v: string | undefined) {
  if (!v) return 0;
  let s = digits(v).replace(/[,\s٬]/g, "").replace("٫", ".");
  const neg = /^\(.*\)$/.test(s) || s.endsWith("-");
  s = s.replace(/[()]/g, "").replace(/-$/, "");
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : 0;
}
function day(v: string | undefined) {
  if (!v) return "";
  const s = digits(excelDate(v.trim()));
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);  // يوم/شهر/سنة مثل كشوف المصارف العراقية
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

// رفع كشف المصرف من Excel أو CSV: نخمن الأعمدة من العناوين، وتگدر تغيرها قبل الرفع
export function BankUpload({ account }: { account: string }) {
  const router = useRouter();
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [head, setHead] = useState(0);
  const [map, setMap] = useState<Partial<Record<Col, number>>>({});
  const [msg, setMsg] = useState("");
  const [busy, start] = useTransition();
  const rows = sheets[0]?.rows ?? [];
  const headers = (rows[head] ?? []).map((h, i) => h || `عمود ${i + 1}`);

  const guess = (rs: string[][]) => {
    let best = 0, score = -1, bestMap: Partial<Record<Col, number>> = {};
    for (let i = 0; i < Math.min(rs.length, 20); i++) {
      const m: Partial<Record<Col, number>> = {};
      (rs[i] ?? []).forEach((h, j) => {
        for (const [k, c] of Object.entries(COLS) as [Col, (typeof COLS)[Col]][]) if (m[k] === undefined && c.words.test((h ?? "").trim())) { m[k] = j; break; }
      });
      const n = Object.keys(m).length;
      if (n > score) { score = n; best = i; bestMap = m; }
    }
    setHead(best);
    setMap(bestMap);
  };

  const parsed: BankRow[] = useMemo(() => {
    const out: BankRow[] = [];
    for (const r of rows.slice(head + 1)) {
      const d = map.day !== undefined ? day(r[map.day]) : "";
      const amount = map.amount !== undefined ? num(r[map.amount]) : (map.credit !== undefined ? Math.abs(num(r[map.credit])) : 0) - (map.debit !== undefined ? Math.abs(num(r[map.debit])) : 0);
      if (!d || !amount) continue;
      out.push({
        day: d, amount,
        description: map.description !== undefined ? (r[map.description] ?? "").trim() || null : null,
        ref: map.ref !== undefined ? (r[map.ref] ?? "").trim() || null : null,
        balance: map.balance !== undefined && r[map.balance] ? num(r[map.balance]) : null,
      });
    }
    return out;
  }, [rows, head, map]);

  async function load(f?: File) {
    if (!f) return;
    setMsg("");
    try {
      const sh = (await readSheets(f)).filter((s) => s.rows.some((r) => r.some(Boolean)));
      if (!sh.length) throw new Error("الملف فارغ.");
      setSheets(sh);
      guess(sh[0].rows);
    } catch (e) {
      setSheets([]);
      setMsg(e instanceof Error ? e.message : "ما گدرت أقرا الملف.");
    }
  }

  return (
    <div className="panel">
      <label>
        ملف كشف المصرف (Excel أو CSV)
        <input type="file" accept=".xlsx,.csv" onChange={(e) => load(e.target.files?.[0])} />
      </label>
      {rows.length > 0 && (
        <>
          <div className="fields" style={{ marginTop: 10 }}>
            <label>
              سطر العناوين
              <select value={head} onChange={(e) => setHead(Number(e.target.value))}>
                {rows.slice(0, 20).map((r, i) => <option key={i} value={i}>{i + 1}: {r.filter(Boolean).slice(0, 4).join(" · ")}</option>)}
              </select>
            </label>
            {(Object.keys(COLS) as Col[]).map((k) => (
              <label key={k}>
                {COLS[k].label}
                <select value={map[k] ?? ""} onChange={(e) => setMap({ ...map, [k]: e.target.value === "" ? undefined : Number(e.target.value) })}>
                  <option value="">—</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          <p className="meta">
            {parsed.length} سطر صالح
            {parsed.length > 0 && ` · من ${parsed.map((p) => p.day).sort()[0]} لحد ${parsed.map((p) => p.day).sort().slice(-1)[0]} · داخل ${parsed.filter((p) => p.amount > 0).reduce((s, p) => s + p.amount, 0).toLocaleString("en-US")} · طالع ${(-parsed.filter((p) => p.amount < 0).reduce((s, p) => s + p.amount, 0)).toLocaleString("en-US")}`}
          </p>
          {parsed.length > 0 && (
            <div className="tbl">
              <table data-plain>
                <thead><tr><th>التاريخ</th><th>البيان</th><th>المرجع</th><th className="n">المبلغ</th></tr></thead>
                <tbody>
                  {parsed.slice(0, 5).map((p, i) => (
                    <tr key={i}><td className="num">{p.day}</td><td>{p.description}</td><td>{p.ref}</td><td className={`n num ${p.amount < 0 ? "neg" : "pos"}`}>{p.amount.toLocaleString("en-US")}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="actions">
            <button
              className="btn"
              type="button"
              disabled={busy || !parsed.length}
              onClick={() =>
                start(async () => {
                  const r = await importBankLines(account, parsed);
                  setMsg(r.error ?? `انرفع ${r.added} سطر${r.skipped ? `، و${r.skipped} كانت مرفوعة قبل أو ناقصة` : ""}.`);
                  if (!r.error) { setSheets([]); router.refresh(); }
                })
              }
            >
              {busy ? "يرفع..." : `ارفع ${parsed.length} سطر`}
            </button>
          </div>
        </>
      )}
      {msg && <p className="meta" role="status">{msg}</p>}
    </div>
  );
}
