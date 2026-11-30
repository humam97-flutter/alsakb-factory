"use client";

import { useMemo, useState } from "react";
import { saveVoucher } from "./actions";

export type Mat = { id: string; code: string | null; name: string; spec: string | null; unit: string; qty: number; unit_price: number; currency: string; store_id?: string | null };
type Line = { key: number; text: string; qty: string; price: string };

const n = (x: number) => (Math.round(x * 1000) / 1000).toLocaleString("en-US");
const label = (m: Mat) => [m.code, m.name, m.spec].filter(Boolean).join(" · ");

// سند متعدد البنود: صرف لأمر عمل، استلام من مورد، أو إرجاع من الورشة
export function VoucherForm({
  kind, materials: allMats, orders, suppliers, order, today, stores = [], store: store0,
}: {
  stores?: { id: string; name: string }[];
  store?: string;
  kind: "issue" | "receive" | "return";
  materials: Mat[];
  orders: { id: string; label: string }[];
  suppliers: { id: string; name: string }[];
  order?: string;
  today: string;
}) {
  const [store, setStore] = useState(store0 ?? stores[0]?.id ?? "");
  const materials = useMemo(() => (stores.length > 1 && store ? allMats.filter((m) => m.store_id === store) : allMats), [allMats, store, stores.length]);
  const byLabel = useMemo(() => new Map(materials.map((m) => [label(m), m])), [materials]);
  const [lines, setLines] = useState<Line[]>([{ key: 1, text: "", qty: "", price: "" }]);
  const set = (k: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const add = () => setLines((ls) => [...ls, { key: Math.max(...ls.map((l) => l.key)) + 1, text: "", qty: "", price: "" }]);

  const rows = lines.map((l) => {
    const m = byLabel.get(l.text);
    const q = Number(l.qty);
    const err = !l.text ? "" : !m ? "اختار المادة من القائمة" : l.qty && (!(q > 0)) ? "الكمية لازم أكبر من صفر" : kind === "issue" && q > m.qty ? `الرصيد ${n(m.qty)} بس` : "";
    return { l, m, q, err };
  });
  const ok = rows.filter((r) => r.m && r.q > 0 && !r.err);
  const bad = rows.some((r) => r.err);
  const payload = JSON.stringify(ok.map((r) => ({ material_id: r.m!.id, qty: r.q, unit_price: kind === "receive" && r.l.price ? Number(r.l.price) : null })));
  const value = ok.reduce((s, r) => s + r.q * (kind === "receive" && r.l.price ? Number(r.l.price) : r.m!.unit_price), 0);

  return (
    <form action={saveVoucher} className="panel">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="lines" value={payload} />
      <datalist id="mats">{materials.map((m) => <option key={m.id} value={label(m)} />)}</datalist>
      <input type="hidden" name="store_id" value={store} />
      <div className="fields">
        {stores.length > 1 && (
          <label>المخزن
            <select value={store} onChange={(e) => { setStore(e.target.value); setLines([{ key: 1, text: "", qty: "", price: "" }]); }}>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label>التاريخ<input type="date" name="day" defaultValue={today} /></label>
        {kind !== "receive" ? (
          <label>{kind === "return" ? "راجعة من أمر العمل" : "لأمر العمل"}
            <select name="order_id" defaultValue={order ?? ""} required={kind === "return"}>
              <option value="">{kind === "return" ? "" : "بدون أمر (استهلاك عام)"}</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        ) : (
          <label>المورد
            <select name="supplier_id" defaultValue="">
              <option value="">بدون</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label>{kind === "receive" ? "سلّمها" : kind === "return" ? "رجّعها" : "استلمها"}<input name="person" placeholder="الاسم" /></label>
        <label>{kind === "receive" ? "رقم الوصل / ملاحظة" : "ملاحظة"}<input name="note" /></label>
      </div>

      <div className="tbl" style={{ marginTop: 14 }}>
        <table data-plain>
          <thead><tr><th>#</th><th>المادة</th><th className="n">الرصيد</th><th className="n">الكمية</th>{kind === "receive" && <th className="n">سعر الوحدة</th>}<th></th></tr></thead>
          <tbody>
            {rows.map(({ l, m, err }, i) => (
              <tr key={l.key}>
                <td className="num">{i + 1}</td>
                <td style={{ minWidth: 260 }}>
                  <input list="mats" value={l.text} onChange={(e) => set(l.key, { text: e.target.value })} placeholder="اكتب الرمز أو الاسم" aria-label="المادة" />
                  {err && <div style={{ color: "var(--bad)", fontSize: 12.5 }}>{err}</div>}
                </td>
                <td className="n">{m && <><span className="num">{n(m.qty)}</span> {m.unit}</>}</td>
                <td className="n"><input type="number" step="any" min="0" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} style={{ maxWidth: 120 }} aria-label="الكمية" /></td>
                {kind === "receive" && <td className="n"><input type="number" step="any" min="0" value={l.price} placeholder={m ? String(m.unit_price) : ""} onChange={(e) => set(l.key, { price: e.target.value })} style={{ maxWidth: 130 }} aria-label="السعر" /></td>}
                <td>{lines.length > 1 && <button type="button" className="btn ghost sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="حذف البند">×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <button type="button" className="btn ghost" onClick={add}>+ بند</button>
        <button className="btn" type="submit" disabled={!ok.length || bad}>حفظ السند ({ok.length} بند)</button>
        {ok.length > 0 && <span className="meta">القيمة تقريباً {Math.round(value).toLocaleString("en-US")}</span>}
      </div>
    </form>
  );
}
