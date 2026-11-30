"use client";

import { useMemo, useState, useTransition } from "react";
import { autoMap, checkRow, SPECS, templateCsv, type Kind } from "@/lib/import-spec";
import { readSheets, type Sheet } from "@/lib/sheet-read";
import { importRows, type ImportResult } from "./actions";

const SHOW = 50;

export function Importer({ kinds, finance }: { kinds: Kind[]; finance: boolean }) {
  const [kind, setKind] = useState<Kind>(kinds[0]);
  const [file, setFile] = useState("");
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [si, setSi] = useState(0);
  const [head, setHead] = useState(0);
  const [map, setMap] = useState<Record<string, number>>({});
  const [err, setErr] = useState("");
  const [update, setUpdate] = useState(true);
  const [onlyBad, setOnlyBad] = useState(false);
  const [res, setRes] = useState<ImportResult | null>(null);
  const [busy, start] = useTransition();

  const spec = SPECS[kind];
  const cols = spec.cols.filter((c) => !c.finance || finance);
  const rows = sheets[si]?.rows ?? [];
  const headers = (rows[head] ?? []).map((h, i) => h || `عمود ${i + 1}`);
  const width = Math.max(headers.length, ...rows.slice(head, head + 50).map((r) => r.length));

  // أول سطر بيه أكثر من عنوان معروف يعتبر سطر العناوين
  const guessHead = (rs: string[][], k: Kind) => {
    let best = 0, score = -1;
    for (let i = 0; i < Math.min(rs.length, 15); i++) {
      const n = Object.keys(autoMap(SPECS[k], rs[i] ?? [])).length;
      if (n > score) { score = n; best = i; }
    }
    return best;
  };
  const remap = (rs: string[][], h: number, k: Kind) => setMap(autoMap(SPECS[k], rs[h] ?? []));

  async function load(f?: File) {
    if (!f) return;
    setErr(""); setRes(null); setFile(f.name);
    try {
      const sh = (await readSheets(f)).filter((s) => s.rows.some((r) => r.some(Boolean)));
      if (!sh.length) throw new Error("الملف فارغ.");
      setSheets(sh); setSi(0);
      const h = guessHead(sh[0].rows, kind);
      setHead(h); remap(sh[0].rows, h, kind);
    } catch (e) {
      setSheets([]);
      setErr(e instanceof Error ? e.message : "ما گدرت أقرا الملف.");
    }
  }

  const checked = useMemo(() => {
    const out: { line: number; cells: Record<string, string>; errors: string[]; row: Record<string, unknown> }[] = [];
    for (let i = head + 1; i < rows.length; i++) {
      const r = rows[i] ?? [];
      if (!r.some((x) => x && x.trim())) continue;
      const cells: Record<string, string> = {};
      for (const c of cols) if (map[c.key] !== undefined) cells[c.key] = r[map[c.key]] ?? "";
      const c = checkRow(spec, cells, finance);
      out.push({ line: i + 1, cells, errors: c.errors, row: c.row });
    }
    return out;
  }, [rows, head, map, kind, finance]); // eslint-disable-line react-hooks/exhaustive-deps

  const bad = checked.filter((c) => c.errors.length).length;
  const good = checked.length - bad;
  const missing = cols.filter((c) => c.required && map[c.key] === undefined);
  const shown = (onlyBad ? checked.filter((c) => c.errors.length) : checked).slice(0, SHOW);

  function template() {
    const blob = new Blob([templateCsv(spec, finance)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `قالب-${spec.label}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function save() {
    setRes(null);
    const payload = JSON.stringify(checked.filter((c) => !c.errors.length).map(({ line, cells }) => ({ line, cells })));
    start(async () => setRes(await importRows(kind, payload, update)));
  }

  return (
    <>
      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="panel-h"><b>1. شنو تستورد</b></div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {kinds.map((k) => (
            <button key={k} type="button" className={`btn sm ${k === kind ? "" : "ghost"}`} aria-pressed={k === kind}
              onClick={() => { setKind(k); setRes(null); if (rows.length) { const h = guessHead(rows, k); setHead(h); remap(rows, h, k); } }}>
              {SPECS[k].label}
            </button>
          ))}
        </div>
        <p className="meta" style={{ margin: "10px 0 6px" }}>
          الأعمدة: {cols.map((c) => c.label + (c.required ? " (مطلوب)" : "")).join("، ")}. {spec.note}
        </p>
        <button type="button" className="btn ghost sm" onClick={template}>نزّل قالب {spec.label}</button>
      </div>

      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="panel-h"><b>2. الملف</b></div>
        <label className="scan-drop">
          <input type="file" accept=".xlsx,.xlsm,.csv,.txt,.xls" onChange={(e) => load(e.target.files?.[0])} />
          <b>{file ? `الملف: ${file}` : "اختار ملف Excel (xlsx) أو CSV"}</b>
          <span className="meta">الملف يبقى بجهازك لحد ما تضغط حفظ. أول سطر بيه العناوين، وكل سطر بعده يعتبر سجل.</span>
        </label>
        {err && <div className="alert" style={{ marginTop: 12, marginBottom: 0 }}>{err}</div>}
        {rows.length > 0 && (
          <div className="fields" style={{ marginTop: 12 }}>
            {sheets.length > 1 && (
              <label>الورقة
                <select value={si} onChange={(e) => { const i = Number(e.target.value); setSi(i); const h = guessHead(sheets[i].rows, kind); setHead(h); remap(sheets[i].rows, h, kind); }}>
                  {sheets.map((s, i) => <option key={i} value={i}>{s.name} ({s.rows.length} سطر)</option>)}
                </select>
              </label>
            )}
            <label>سطر العناوين
              <select value={head} onChange={(e) => { const h = Number(e.target.value); setHead(h); remap(rows, h, kind); }}>
                {rows.slice(0, 15).map((r, i) => <option key={i} value={i}>{`سطر ${i + 1}: ${(r ?? []).filter(Boolean).slice(0, 4).join(" | ").slice(0, 60)}`}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>

      {rows.length > 0 && (
        <>
          <div className="panel" style={{ marginBottom: 14 }}>
            <div className="panel-h"><b>3. ربط الأعمدة</b><span className="meta">النظام ربطها حسب العناوين، صحح إذا أكو غلط</span></div>
            <div className="fields">
              {cols.map((c) => (
                <label key={c.key}>
                  {c.label}{c.required ? " *" : ""}
                  <select value={map[c.key] ?? ""} onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value === "") delete n[c.key]; else n[c.key] = Number(e.target.value); return n; })}>
                    <option value="">لا يوجد</option>
                    {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{headers[i] ?? `عمود ${i + 1}`}</option>)}
                  </select>
                  {c.hint && <span className="meta">{c.hint}</span>}
                </label>
              ))}
            </div>
            {missing.length > 0 && <div className="alert" style={{ marginTop: 12, marginBottom: 0 }}>لازم تربط: {missing.map((c) => c.label).join("، ")}</div>}
          </div>

          <div className="kpis">
            <div className="kpi"><span>السطور</span><b className="num">{checked.length}</b></div>
            <div className="kpi"><span>جاهزة للحفظ</span><b className="num">{good}</b></div>
            <div className="kpi"><span>بيها أخطاء</span><b className="num">{bad}</b><span className="meta">{bad ? "ما تنحفظ، صححها بالملف وارفعه مرة ثانية" : "ماكو"}</span></div>
          </div>

          <div className="bar" style={{ marginTop: 14 }}>
            <h3 className="sec" style={{ margin: 0 }}>4. المعاينة</h3>
            {bad > 0 && <label className="row" style={{ gap: 6, fontSize: 13.5 }}><input type="checkbox" checked={onlyBad} onChange={(e) => setOnlyBad(e.target.checked)} /> بس السطور الغلط</label>}
          </div>
          <div className="tbl">
            <table data-plain>
              <thead><tr><th className="n">السطر</th><th>الحالة</th>{cols.filter((c) => map[c.key] !== undefined).map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.line}>
                    <td className="n num">{r.line}</td>
                    <td>{r.errors.length ? <span style={{ color: "var(--bad)", fontSize: 13, whiteSpace: "normal", display: "inline-block", minWidth: 220 }}>{r.errors.join("، ")}</span> : <span className="pill tone-ok">تمام</span>}</td>
                    {cols.filter((c) => map[c.key] !== undefined).map((c) => <td key={c.key}>{c.type === "date" && r.row[c.key] ? String(r.row[c.key]) : r.cells[c.key]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {checked.length > SHOW && <p className="meta">معروض أول {SHOW} سطر من {onlyBad ? bad : checked.length}.</p>}

          <div className="panel" style={{ marginTop: 14 }}>
            <div className="panel-h"><b>5. الحفظ</b></div>
            {spec.nameKey && kind !== "materials" && (
              <label className="row" style={{ gap: 6, fontSize: 13.5, marginBottom: 10 }}>
                <input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} /> حدّث الموجود بنفس الاسم (إذا تشيلها، الموجود ينترك مثل ما هو)
              </label>
            )}
            <button type="button" className="btn" disabled={busy || !good || missing.length > 0} onClick={save}>
              {busy ? "دا يحفظ..." : `احفظ ${good} سطر`}
            </button>
            {res && (
              <div className={`alert ${res.ok ? "ok" : ""}`} style={{ marginTop: 12, marginBottom: 0 }}>
                <b>{res.message}</b>{" "}
                {`انضاف ${res.inserted}، انحدّث ${res.updated}، انترك ${res.skipped}${res.failed.length ? `، فشل ${res.failed.length}` : ""}.`}
                {res.failed.length > 0 && (
                  <ul style={{ margin: "6px 0 0", paddingInlineStart: 18 }}>
                    {res.failed.slice(0, 20).map((f) => <li key={f.line}>سطر {f.line}: {f.error}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
