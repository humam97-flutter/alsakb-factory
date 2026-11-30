"use client";

import { useMemo, useState } from "react";
import { saveVoucher } from "../actions";
import type { Mat } from "../voucher-form";

const n = (x: number) => (Math.round(x * 1000) / 1000).toLocaleString("en-US");

// الجرد: تكتب العد الفعلي بجنب كل مادة، والنظام يسجل الفروقات بس بسند جرد واحد
export function CountForm({ materials: allMats, today, stores = [] }: { materials: (Mat & { kind: string | null; location: string | null })[]; today: string; stores?: { id: string; name: string }[] }) {
  const [store, setStore] = useState(stores[0]?.id ?? "");
  const materials = useMemo(() => (stores.length > 1 && store ? allMats.filter((m) => m.store_id === store) : allMats), [allMats, store, stores.length]);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const kinds = useMemo(() => [...new Set(materials.map((m) => m.kind).filter(Boolean))] as string[], [materials]);
  const shown = materials.filter((m) => (!kind || m.kind === kind) && (!q || [m.code, m.name, m.spec, m.location].join(" ").includes(q)));
  const diffs = materials
    .filter((m) => counted[m.id] !== undefined && counted[m.id] !== "")
    .map((m) => ({ m, c: Number(counted[m.id]), d: Number(counted[m.id]) - Number(m.qty) }))
    .filter((x) => Number.isFinite(x.c) && x.c >= 0);
  const changed = diffs.filter((x) => Math.abs(x.d) > 1e-9);
  const value = changed.reduce((s, x) => s + x.d * Number(x.m.unit_price), 0);
  const payload = JSON.stringify(diffs.map((x) => ({ material_id: x.m.id, qty: x.c })));

  return (
    <form action={saveVoucher}>
      <input type="hidden" name="kind" value="count" />
      <input type="hidden" name="lines" value={payload} />
      <input type="hidden" name="store_id" value={store} />
      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="fields">
          {stores.length > 1 && (
            <label>المخزن
              <select value={store} onChange={(e) => { setStore(e.target.value); setCounted({}); }}>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          <label>بحث<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="الرمز أو الاسم أو المكان" /></label>
          <label>النوع<select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">الكل</option>{kinds.map((k) => <option key={k}>{k}</option>)}</select></label>
          <label>تاريخ الجرد<input type="date" name="day" defaultValue={today} /></label>
          <label>اللي سوّا الجرد<input name="person" /></label>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi"><span>انعدّت</span><b className="num">{diffs.length} / {materials.length}</b></div>
        <div className="kpi"><span>بيها فرق</span><b className="num">{changed.length}</b></div>
        <div className="kpi"><span>قيمة الفرق</span><b className={`num ${value < 0 ? "neg" : ""}`} dir="ltr">{Math.round(value).toLocaleString("en-US")}</b><span className="meta">بسعر المخزن، العملات مخلوطة إذا أكو مواد بالدولار</span></div>
      </div>
      <div className="tbl">
        <table data-plain>
          <thead><tr><th>الرمز</th><th>المادة</th><th>المكان</th><th className="n">بالنظام</th><th className="n">العد الفعلي</th><th className="n">الفرق</th></tr></thead>
          <tbody>
            {shown.map((m) => {
              const c = counted[m.id];
              const d = c !== undefined && c !== "" ? Number(c) - Number(m.qty) : null;
              return (
                <tr key={m.id}>
                  <td className="num">{m.code}</td>
                  <td>{[m.name, m.spec].filter(Boolean).join(" · ")}</td>
                  <td>{m.location}</td>
                  <td className="n"><span className="num">{n(Number(m.qty))}</span> {m.unit}</td>
                  <td className="n"><input type="number" step="any" min="0" value={c ?? ""} onChange={(e) => setCounted((x) => ({ ...x, [m.id]: e.target.value }))} style={{ maxWidth: 120 }} aria-label={`عد ${m.name}`} /></td>
                  <td className={`n ${d && d < 0 ? "neg" : d && d > 0 ? "pos" : ""}`}>{d === null ? "" : d === 0 ? "مطابق" : <span className="num" dir="ltr">{(d > 0 ? "+" : "") + n(d)}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="panel" style={{ marginTop: 14 }}>
        <div className="fields"><label className="full">ملاحظة<input name="note" placeholder="مثلاً: جرد نهاية السنة" /></label></div>
        <div className="actions">
          <button className="btn" type="submit" disabled={!diffs.length}>اعتماد الجرد ({changed.length} فرق)</button>
          <span className="meta">المواد اللي ما كتبت عدها تبقى مثل ما هي.</span>
        </div>
      </div>
    </form>
  );
}
