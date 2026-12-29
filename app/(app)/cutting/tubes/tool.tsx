"use client";

import { useEffect, useMemo, useState } from "react";
import { PrintButton } from "@/components/print-button";
import { kgPerM, nestTubes, type Profile, type TubePart, type TubeStock } from "@/lib/tube-nest";

type State = {
  profile: Profile;
  price: number; // دينار/كغم
  kerf: number;
  head: number;
  tail: number;
  minRemnant: number;
  stocks: TubeStock[];
  parts: TubePart[];
};

const DEF: State = {
  profile: { kind: "round", a: 48.3, b: 0, t: 3.2, kgm: 0, density: 7.85 },
  price: 0,
  kerf: 0.3,
  head: 5,
  tail: 100,
  minRemnant: 500,
  stocks: [{ len: 6000, qty: null }],
  parts: [{ name: "قطعة 1", len: 1200, qty: 4 }],
};
const KEY = "tube-nest-v1";
const KIND: Record<Profile["kind"], string> = { round: "أنبوب دائري", square: "مقطع مربع", rect: "مقطع مستطيل", custom: "وزن المتر يدوي" };
const n0 = (v: string) => (v.trim() === "" ? 0 : Number(v));
const fmt = (v: number, d = 0) => v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });

// لصق من Excel أو كتابة سطور: «الاسم، الطول، العدد» أو «الطول×العدد»
function parseLines(text: string): TubePart[] {
  const out: TubePart[] = [];
  for (const raw of text.split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+)$/i.exec(line);
    if (m) {
      out.push({ name: `${m[1]}`, len: Number(m[1]), qty: Number(m[2]) });
      continue;
    }
    const cells = line.split(/\t|[,،;]/).map((c) => c.trim());
    const nums = cells.map((c) => Number(c)).filter((v, i) => cells[i] !== "" && Number.isFinite(v));
    if (nums.length < 2) continue;
    const name = cells.find((c) => c && !Number.isFinite(Number(c))) ?? `${nums[0]}`;
    out.push({ name, len: nums[0], qty: Math.round(nums[1]) });
  }
  return out;
}

export function TubeTool() {
  const [s, setS] = useState<State>(DEF);
  const [paste, setPaste] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (v) setS({ ...DEF, ...JSON.parse(v) });
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
  }, [s, ready]);

  const set = <K extends keyof State>(k: K, v: State[K]) => setS((x) => ({ ...x, [k]: v }));
  const res = useMemo(() => nestTubes(s.parts, s.stocks, { kerf: s.kerf, head: s.head, tail: s.tail, minRemnant: s.minRemnant }), [s]);
  const kgm = kgPerM(s.profile);

  const sum = useMemo(() => {
    const need = s.parts.reduce((a, p) => a + Math.max(0, p.len) * Math.max(0, p.qty), 0);
    const total = res.bars.reduce((a, b) => a + b.len, 0);
    const buy = new Map<number, number>();
    const fromStock = new Map<number, number>();
    for (const b of res.bars) (b.buy ? buy : fromStock).set(b.len, ((b.buy ? buy : fromStock).get(b.len) ?? 0) + 1);
    const rems = res.bars.filter((b) => b.left >= s.minRemnant).map((b) => b.left);
    const remLen = rems.reduce((a, v) => a + v, 0);
    const scrap = Math.max(0, total - need - remLen);
    return { need, total, buy, fromStock, rems, remLen, scrap, util: total ? need / total : 0 };
  }, [res, s.parts, s.minRemnant]);
  const kg = (mm: number) => (mm / 1000) * kgm;

  return (
    <>
      <div className="panel noprint">
        <h3 style={{ marginTop: 0 }}>المقطع والماكنة</h3>
        <div className="fields">
          <label>نوع المقطع
            <select value={s.profile.kind} onChange={(e) => set("profile", { ...s.profile, kind: e.target.value as Profile["kind"] })}>
              {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {s.profile.kind === "custom" ? (
            <label>وزن المتر (كغم/م)<input inputMode="decimal" value={s.profile.kgm} onChange={(e) => set("profile", { ...s.profile, kgm: n0(e.target.value) })} /></label>
          ) : (
            <>
              <label>{s.profile.kind === "round" ? "القطر الخارجي (ملم)" : "العرض (ملم)"}<input inputMode="decimal" value={s.profile.a} onChange={(e) => set("profile", { ...s.profile, a: n0(e.target.value) })} /></label>
              {s.profile.kind === "rect" && <label>الارتفاع (ملم)<input inputMode="decimal" value={s.profile.b} onChange={(e) => set("profile", { ...s.profile, b: n0(e.target.value) })} /></label>}
              <label>السمك (ملم)<input inputMode="decimal" value={s.profile.t} onChange={(e) => set("profile", { ...s.profile, t: n0(e.target.value) })} /></label>
            </>
          )}
          <label>سعر الكيلو (دينار)<input inputMode="decimal" value={s.price} onChange={(e) => set("price", n0(e.target.value))} /></label>
          <label>عرض خط القص (ملم)<input inputMode="decimal" value={s.kerf} onChange={(e) => set("kerf", n0(e.target.value))} /><small>ليزر الأنابيب حوالي 0.2 إلى 0.4، المنشار 2 إلى 3</small></label>
          <label>قص الرأس (ملم)<input inputMode="decimal" value={s.head} onChange={(e) => set("head", n0(e.target.value))} /><small>تعديل وجه البايب قبل أول قطعة</small></label>
          <label>ذيل الماكنة (ملم)<input inputMode="decimal" value={s.tail} onChange={(e) => set("tail", n0(e.target.value))} /><small>آخر البايب اللي تمسكه الفكوك وما توصله الحرقة</small></label>
          <label>أصغر بقية تنحفظ (ملم)<input inputMode="decimal" value={s.minRemnant} onChange={(e) => set("minRemnant", n0(e.target.value))} /></label>
        </div>
        <p className="meta">وزن المتر: <b className="num">{fmt(kgm, 2)}</b> كغم/م</p>
      </div>

      <div className="panel noprint">
        <h3 style={{ marginTop: 0 }}>أطوال البايبات</h3>
        <p className="meta">العدد فارغ يعني نشتري حسب الحاجة. أشّر «بقية» للقطع الموجودة بالمخزن من شغل سابق حتى تنستهلك أول.</p>
        <div className="tbl">
          <table data-plain>
            <thead><tr><th className="n">الطول (ملم)</th><th className="n">العدد بالمخزن</th><th>بقية</th><th /></tr></thead>
            <tbody>
              {s.stocks.map((st, i) => (
                <tr key={i}>
                  <td className="n"><input inputMode="decimal" value={st.len} onChange={(e) => set("stocks", s.stocks.map((x, k) => (k === i ? { ...x, len: n0(e.target.value) } : x)))} /></td>
                  <td className="n"><input inputMode="numeric" placeholder="شراء" value={st.qty ?? ""} onChange={(e) => set("stocks", s.stocks.map((x, k) => (k === i ? { ...x, qty: e.target.value.trim() === "" ? null : n0(e.target.value) } : x)))} /></td>
                  <td><input type="checkbox" checked={!!st.remnant} onChange={(e) => set("stocks", s.stocks.map((x, k) => (k === i ? { ...x, remnant: e.target.checked } : x)))} /></td>
                  <td><button type="button" className="btn ghost danger" onClick={() => set("stocks", s.stocks.filter((_, k) => k !== i))}>حذف</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions">
          <button type="button" className="btn ghost" onClick={() => set("stocks", [...s.stocks, { len: 6000, qty: null }])}>إضافة طول</button>
          <button type="button" className="btn ghost" onClick={() => set("stocks", [...s.stocks, { len: 1500, qty: 1, remnant: true }])}>إضافة بقية من المخزن</button>
        </div>
      </div>

      <div className="panel noprint">
        <h3 style={{ marginTop: 0 }}>القطع المطلوبة</h3>
        <div className="tbl">
          <table data-plain>
            <thead><tr><th>القطعة</th><th className="n">الطول (ملم)</th><th className="n">العدد</th><th /></tr></thead>
            <tbody>
              {s.parts.map((p, i) => (
                <tr key={i}>
                  <td><input value={p.name} onChange={(e) => set("parts", s.parts.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} /></td>
                  <td className="n"><input inputMode="decimal" value={p.len} onChange={(e) => set("parts", s.parts.map((x, k) => (k === i ? { ...x, len: n0(e.target.value) } : x)))} /></td>
                  <td className="n"><input inputMode="numeric" value={p.qty} onChange={(e) => set("parts", s.parts.map((x, k) => (k === i ? { ...x, qty: n0(e.target.value) } : x)))} /></td>
                  <td><button type="button" className="btn ghost danger" onClick={() => set("parts", s.parts.filter((_, k) => k !== i))}>حذف</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions">
          <button type="button" className="btn ghost" onClick={() => set("parts", [...s.parts, { name: `قطعة ${s.parts.length + 1}`, len: 0, qty: 1 }])}>إضافة قطعة</button>
        </div>
        <details style={{ marginTop: 10 }}>
          <summary>لصق قائمة من Excel</summary>
          <p className="meta">كل سطر: الاسم، الطول، العدد (أو الطول×العدد). الأعمدة من Excel تنلصق مباشرة.</p>
          <textarea rows={5} dir="auto" value={paste} onChange={(e) => setPaste(e.target.value)} style={{ width: "100%" }} />
          <div className="actions">
            <button type="button" className="btn" disabled={!parseLines(paste).length} onClick={() => { set("parts", [...s.parts.filter((p) => p.len > 0), ...parseLines(paste)]); setPaste(""); }}>
              أضف {parseLines(paste).length || ""} قطعة
            </button>
          </div>
        </details>
      </div>

      <div className="nest-card">
        <div className="nest-head">
          <h3>النتيجة</h3>
          <span className="meta">{KIND[s.profile.kind]}{s.profile.kind !== "custom" ? ` ${s.profile.a}${s.profile.kind === "rect" ? `×${s.profile.b}` : ""}×${s.profile.t}` : ""}</span>
          <span style={{ marginInlineStart: "auto" }} className="noprint"><PrintButton /></span>
        </div>
        {res.unplaced.length > 0 && (
          <p style={{ color: "var(--bad)" }}>ما انحطت: {res.unplaced.map((u) => `${u.name} ${u.len} ملم ×${u.qty}`).join("، ")}. القطعة أطول من أي بايب بعد قص الرأس والذيل، أو المخزن ما يكفي وما بيه طول للشراء.</p>
        )}
        <div className="nest-stats">
          {[...sum.fromStock].map(([len, c]) => <span key={`s${len}`}>من المخزن <b>{c} × {fmt(len)}</b></span>)}
          {[...sum.buy].map(([len, c]) => <span key={`b${len}`}>للشراء <b>{c} × {fmt(len)}</b></span>)}
          <span>الاستغلال <b>{fmt(sum.util * 100, 1)}%</b></span>
          <span>طول القطع <b>{fmt(sum.need / 1000, 2)}</b> م</span>
          <span>البقايا <b>{fmt(sum.remLen / 1000, 2)}</b> م ({sum.rems.length})</span>
          <span>الهدر <b>{fmt(sum.scrap / 1000, 2)}</b> م</span>
          {kgm > 0 && <span>الوزن الكلي <b>{fmt(kg(sum.total), 1)}</b> كغم</span>}
          {kgm > 0 && <span>وزن الهدر <b>{fmt(kg(sum.scrap), 1)}</b> كغم</span>}
          {kgm > 0 && s.price > 0 && <span>كلفة المادة للشراء <b>{fmt(kg(res.bars.filter((b) => b.buy).reduce((a, b) => a + b.len, 0)) * s.price)}</b> دينار</span>}
        </div>

        <div className="tube-list">
          {res.groups.map((g, i) => (
            <div key={i} className="tube-row">
              <div className="tube-meta">
                <b className="num">{g.count}×</b> بايب <bdi className="num ltr">{fmt(g.len)}</bdi> {g.buy ? <span className="pill tone-warn">شراء</span> : g.remnant ? <span className="pill tone-ok">بقية</span> : <span className="pill">مخزن</span>}
                <span className="meta"> · يبقى <bdi className="num ltr">{fmt(g.left)}</bdi> ملم {g.left >= s.minRemnant ? "(بقية تنحفظ)" : "(هدر)"}</span>
              </div>
              <div className="tube-bar" aria-label={g.cuts.map((c) => `${c.name} ${c.len}`).join("، ")}>
                {s.head > 0 && <span className="tube-trim" style={{ width: `${(s.head / g.len) * 100}%` }} />}
                {g.cuts.map((c, k) => (
                  <span key={k} className="tube-cut" style={{ width: `${((c.len + s.kerf) / g.len) * 100}%`, ["--c" as string]: `var(--nest-${s.parts.findIndex((p) => p.name === c.name && Number(p.len) === c.len) % 6})` }} title={`${c.name} ${c.len} ملم`}>
                    <i>{fmt(c.len)}</i>
                  </span>
                ))}
                <span className={g.left >= s.minRemnant ? "tube-rem" : "tube-scrap"} style={{ flex: 1 }} />
              </div>
              <div className="meta tube-cuts">{g.cuts.map((c) => `${c.name} ${fmt(c.len)}`).join(" + ")}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
