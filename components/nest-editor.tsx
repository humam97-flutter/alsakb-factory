"use client";

// تعديل مخطط القص باليد: اسحب القطعة بالماوس أو بالإصبع، دوّرها 90 درجة، أو لزّگها لليسار/لتحت.
// كل حركة تنفحص: القطعة الحمرا طالعة من اللوح أو متداخلة أو أقرب من عرض خط القص لغيرها، والحفظ يتقفل لحد ما تنصلح.
import { useMemo, useRef, useState } from "react";
import { placeGeom, type Geom } from "@/lib/dxf-import";
import { checkLayout, stripRemnants } from "@/lib/nest-check";
import type { Placed } from "@/lib/nesting";
import { GeomShape } from "./nest-svg";

type Props = {
  id: string;
  L: number;
  W: number;
  edge: number;
  kerf: number;
  minRemnant: number;
  placed: Placed[];
  geoms: Record<string, Geom | null | undefined>;
  action: (form: FormData) => void | Promise<void>;
};

const r1 = (v: number) => Math.round(v * 10) / 10;

// تدوير 90 درجة حول مركز القطعة
function turn(p: Placed): Placed {
  if (p.shape !== "rect" && Math.abs(p.w - p.h) < 0.01) return p; // القرص ما يفرق
  const ang = (((p.ang ?? (p.rot ? 90 : 0)) + 90) % 360 + 360) % 360;
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  const rot = ang % 90 === 0 ? ang === 90 || ang === 270 : true;
  return { ...p, w: p.h, h: p.w, x: r1(cx - p.h / 2), y: r1(cy - p.w / 2), rot, ...(ang ? { ang } : { ang: undefined }) };
}

export function NestEditor({ id, L, W, edge, kerf, minRemnant, placed: start, geoms, action }: Props) {
  const [placed, setPlaced] = useState<Placed[]>(start);
  const [sel, setSel] = useState<number | null>(null);
  const [hist, setHist] = useState<Placed[][]>([]);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; dx: number; dy: number; moved: boolean; before: Placed[] } | null>(null);

  const problems = useMemo(() => checkLayout(placed, geoms, L, W, edge, kerf), [placed, geoms, L, W, edge, kerf]);
  const bad = useMemo(() => new Map(problems.map((p) => [p.i, p.why])), [problems]);
  const rems = useMemo(() => stripRemnants(placed, geoms, L, W, kerf, minRemnant), [placed, geoms, L, W, kerf, minRemnant]);
  const changed = JSON.stringify(placed) !== JSON.stringify(start);

  const fs = Math.max(L, W) / 55;
  const ids = [...new Set(placed.map((p) => p.part_id))];
  const tone = (pid: string) => `var(--nest-${ids.indexOf(pid) % 6})`;

  const toSvg = (e: { clientX: number; clientY: number }) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: pt.x, y: pt.y };
  };
  const commit = (next: Placed[], before = placed) => {
    setHist((h) => [...h.slice(-30), before]);
    setPlaced(next);
  };
  const update = (i: number, f: (p: Placed) => Placed) => commit(placed.map((p, k) => (k === i ? f(p) : p)));

  // تلزيگ: نحرك القطعة خطوة خطوة لحد ما تلزگ بغيرها أو بحافة اللوح
  const slide = (i: number, dx: number, dy: number) => {
    let cur = placed;
    const okAt = (arr: Placed[]) => !checkLayout(arr, geoms, L, W, edge, kerf).some((p) => p.i === i);
    if (!okAt(cur)) return;
    for (const step of [50, 10, 2, 0.5]) {
      for (let n = 0; n < 2000; n++) {
        const next = cur.map((p, k) => (k === i ? { ...p, x: r1(p.x + dx * step), y: r1(p.y + dy * step) } : p));
        if (!okAt(next)) break;
        cur = next;
      }
    }
    if (cur !== placed) commit(cur);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (sel === null) return;
    const s = e.shiftKey ? 10 : 1;
    const mv: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
    if (mv[e.key]) {
      e.preventDefault();
      update(sel, (p) => ({ ...p, x: r1(p.x + mv[e.key][0]), y: r1(p.y + mv[e.key][1]) }));
    } else if (e.key === "r" || e.key === "R") update(sel, turn);
    else if (e.key === "Escape") setSel(null);
  };

  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) setHist((h) => [...h.slice(-30), d.before]);
  };

  const selP = sel !== null ? placed[sel] : null;
  return (
    <div className="nest-edit" onKeyDown={onKey}>
      <div className="actions" style={{ marginTop: 0 }}>
        <button type="button" className="btn ghost" disabled={sel === null} onClick={() => sel !== null && update(sel, turn)} title="R">تدوير 90°</button>
        <button type="button" className="btn ghost" disabled={sel === null} onClick={() => sel !== null && slide(sel, -1, 0)}>لزّگ لليسار</button>
        <button type="button" className="btn ghost" disabled={sel === null} onClick={() => sel !== null && slide(sel, 0, -1)}>لزّگ لفوگ</button>
        <button type="button" className="btn ghost" disabled={!hist.length} onClick={() => { setPlaced(hist[hist.length - 1]); setHist((h) => h.slice(0, -1)); }}>تراجع</button>
        <button type="button" className="btn ghost" disabled={!changed} onClick={() => { commit(start); setSel(null); }}>رجّع الأصلي</button>
      </div>
      <p className="meta" style={{ margin: "4px 0 8px" }}>
        {selP ? <>المختارة: <b>{selP.name}</b> <bdi className="num ltr">{Math.round(selP.w)}×{Math.round(selP.h)}</bdi> بمكان <bdi className="num ltr">X {Math.round(selP.x)} · Y {Math.round(selP.y)}</bdi>. الأسهم تحرك 1 ملم (ويا Shift 10 ملم)، وحرف R يدوّر.</> : "اضغط على قطعة واسحبها لمكانها الجديد."}
      </p>
      <svg
        ref={svg}
        tabIndex={0}
        className="nest"
        viewBox={`${-fs * 0.2} ${-fs * 0.2} ${L + fs * 0.4} ${W + fs * 0.4}`}
        style={{ maxWidth: 1100, touchAction: "none", outline: "none" }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const q = toSvg(e);
          const x = r1(q.x - d.dx), y = r1(q.y - d.dy);
          d.moved = true;
          setPlaced((arr) => arr.map((p, k) => (k === d.i ? { ...p, x, y } : p)));
        }}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onPointerDown={(e) => { if (e.target === e.currentTarget) setSel(null); }}
      >
        <rect x={0} y={0} width={L} height={W} className="nest-plate" />
        {edge > 0 && <rect x={edge} y={edge} width={L - 2 * edge} height={W - 2 * edge} className="nest-edge" />}
        {rems.map((r, i) => <rect key={`r${i}`} x={r.x} y={r.y} width={r.w} height={r.h} className="nest-rem" fill="none" />)}
        {placed.map((p, i) => (
          <g
            key={i}
            className={`nest-drag${sel === i ? " on" : ""}${bad.has(i) ? " bad" : ""}`}
            style={{ ["--c" as string]: bad.has(i) ? "var(--bad)" : tone(p.part_id), cursor: "grab" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture?.(e.pointerId);
              const q = toSvg(e);
              setSel(i);
              drag.current = { i, dx: q.x - p.x, dy: q.y - p.y, moved: false, before: placed };
            }}
          >
            <title>{`${p.name}${bad.has(i) ? ` · ${bad.get(i)}` : ""}`}</title>
            {geoms[p.part_id] ? (
              <GeomShape g={placeGeom(geoms[p.part_id]!, p)} />
            ) : p.shape === "rect" ? (
              <rect x={p.x} y={p.y} width={p.w} height={p.h} className="nest-part" />
            ) : (
              <>
                <circle cx={p.x + p.w / 2} cy={p.y + p.h / 2} r={p.w / 2} className="nest-part" />
                {p.inner ? <circle cx={p.x + p.w / 2} cy={p.y + p.h / 2} r={p.inner / 2} className="nest-hole" /> : null}
              </>
            )}
          </g>
        ))}
      </svg>
      {problems.length > 0 && (
        <p className="meta" style={{ color: "var(--bad)" }}>
          {problems.length} قطعة بالأحمر: {problems.slice(0, 3).map((p) => `${placed[p.i].name} ${p.why}`).join("، ")}{problems.length > 3 ? "…" : ""}
        </p>
      )}
      <form action={action} className="row" style={{ marginTop: 8 }}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="layout" value={JSON.stringify(placed)} />
        <button className="btn" type="submit" disabled={!changed || problems.length > 0}>حفظ التعديل</button>
        <span className="meta">البقايا (الخط الأخضر) تنحسب من جديد بعد الحفظ: الشريط اللي يمين آخر قطعة والشريط اللي فوگ القطع. فكلما لزّگت القطع لليسار، تكبر البقية.</span>
      </form>
    </div>
  );
}
