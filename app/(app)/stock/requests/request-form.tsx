"use client";

import { useMemo, useState } from "react";
import type { Mat } from "../voucher-form";
import { saveMaterialRequest } from "./actions";

type Line = { key: number; text: string; qty: string };
const label = (m: Mat) => [m.code, m.name, m.spec].filter(Boolean).join(" · ");
const n = (x: number) => (Math.round(x * 1000) / 1000).toLocaleString("en-US");

// طلب مواد: يختار المخزن والمواد والكميات، ويروح لأمين المخزن
export function RequestForm({ materials: all, stores, orders, order, me }: { materials: Mat[]; stores: { id: string; name: string }[]; orders: { id: string; label: string }[]; order?: string; me: string }) {
  const [store, setStore] = useState(stores[0]?.id ?? "");
  const materials = useMemo(() => (stores.length > 1 && store ? all.filter((m) => m.store_id === store) : all), [all, store, stores.length]);
  const byLabel = useMemo(() => new Map(materials.map((m) => [label(m), m])), [materials]);
  const [lines, setLines] = useState<Line[]>([{ key: 1, text: "", qty: "" }]);
  const set = (k: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const rows = lines.map((l) => ({ l, m: byLabel.get(l.text), q: Number(l.qty) }));
  const ok = rows.filter((r) => r.m && r.q > 0);
  const payload = JSON.stringify(ok.map((r) => ({ material_id: r.m!.id, qty: r.q })));
  return (
    <form action={saveMaterialRequest} className="panel">
      <input type="hidden" name="lines" value={payload} />
      <input type="hidden" name="store_id" value={store} />
      <datalist id="req-mats">{materials.map((m) => <option key={m.id} value={label(m)} />)}</datalist>
      <div className="fields">
        {stores.length > 1 && (
          <label>من مخزن
            <select value={store} onChange={(e) => { setStore(e.target.value); setLines([{ key: 1, text: "", qty: "" }]); }}>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label>لأمر العمل
          <select name="order_id" defaultValue={order ?? ""}>
            <option value="">بدون أمر (استهلاك عام)</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        <label>المستلم بالورشة<input name="requester" defaultValue={me} /></label>
        <label>نحتاجها قبل<input type="date" name="needed_by" /></label>
        <label className="full">ملاحظة<input name="note" placeholder="مثلاً: للحام الخزان، الوردية المسائية" /></label>
      </div>
      <div className="tbl" style={{ marginTop: 14 }}>
        <table data-plain>
          <thead><tr><th>#</th><th>المادة</th><th className="n">الموجود</th><th className="n">الكمية المطلوبة</th><th></th></tr></thead>
          <tbody>
            {rows.map(({ l, m }, i) => (
              <tr key={l.key}>
                <td className="num">{i + 1}</td>
                <td style={{ minWidth: 260 }}>
                  <input list="req-mats" value={l.text} onChange={(e) => set(l.key, { text: e.target.value })} placeholder="اكتب الرمز أو الاسم" aria-label="المادة" />
                  {l.text && !m && <div style={{ color: "var(--bad)", fontSize: 12.5 }}>اختار المادة من القائمة</div>}
                </td>
                <td className="n">{m && <><span className="num">{n(m.qty)}</span> {m.unit}</>}</td>
                <td className="n"><input type="number" step="any" min="0" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} style={{ maxWidth: 120 }} aria-label="الكمية" /></td>
                <td>{lines.length > 1 && <button type="button" className="btn ghost sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="حذف البند">×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <button type="button" className="btn ghost" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, text: "", qty: "" }])}>+ بند</button>
        <button className="btn" type="submit" disabled={!ok.length}>ارفع الطلب ({ok.length} بند)</button>
        <span className="meta">يروح لأمين المخزن يوافق ويصرف.</span>
      </div>
    </form>
  );
}
