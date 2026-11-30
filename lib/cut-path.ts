// مسار القص على اللوح: شنو ينقص أول، ومنين تدخل الحرقة، وكم تتنقل الماكنة بين القطع
// القواعد:
// 1. فتحات القطعة تنقص قبل حدها الخارجي (حتى ما تتحرك القطعة بعد ما تنفصل).
// 2. القطعة المرصوفة داخل فتحة قطعة ثانية تنقص قبل تلك الفتحة.
// 3. بين القطع: أقرب قطعة للمكان الحالي (يبدي من زاوية اللوح).
// 4. الدخول (Lead-in): للفتحة من جوه الفتحة، وللحد الخارجي من برة القطعة، فأثر الثقب يبقى بالسكراب.
// 5. الحافة المشتركة: حافتين مستقيمتين لقطعتين متلاصقتين بينهن عرض خط القص بالضبط ← قصة وحدة تكفي.
import { placeGeom, type Geom, type Pt } from "./dxf-import";
import { basicGeom } from "./nest-shape";
import type { Placed } from "./nesting";

export type Contour = {
  part: number; // رقم القطعة بمصفوفة placed
  kind: "hole" | "outer";
  pts: Pt[]; // حلقة مغلقة تبدي وتنتهي بنقطة الثقب
  circle?: { cx: number; cy: number; r: number };
  pierce: Pt; // وين تثقب الحرقة (بالسكراب)
  start: Pt; // أول نقطة على الحد بعد الدخول
  len: number; // طول القص
};
export type CutPath = {
  contours: Contour[]; // بترتيب القص
  rapids: [Pt, Pt][]; // تنقلات بدون قص
  common: [Pt, Pt][]; // الحواف المشتركة
  cutLen: number; // طول القص الكلي قبل خصم المشترك
  commonLen: number;
  rapidLen: number;
  pierces: number;
};

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const perim = (pts: Pt[]) => pts.reduce((s, p, i) => s + dist(p, pts[(i + 1) % pts.length]), 0);
const area = (pts: Pt[]) => pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0) / 2;
const centroid = (pts: Pt[]): Pt => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const bbox = (pts: Pt[]) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
function inside(p: Pt, poly: Pt[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const circlePts = (cx: number, cy: number, r: number, n = 48): Pt[] => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]);

// شكل القطعة بمكانها على اللوح
export function placedShape(p: Placed, geoms?: Record<string, Geom | null | undefined>): { outer: Pt[]; outerCircle?: { cx: number; cy: number; r: number }; holes: { pts: Pt[]; circle?: { cx: number; cy: number; r: number } }[] } {
  const g = geoms?.[p.part_id];
  if (g) {
    const pg = placeGeom(g, p);
    return {
      outer: pg.circle ? circlePts(p.x + p.w / 2, p.y + p.h / 2, pg.circle) : pg.outer,
      ...(pg.circle ? { outerCircle: { cx: p.x + p.w / 2, cy: p.y + p.h / 2, r: pg.circle } } : {}),
      holes: pg.holes.map((h) => (h.kind === "circle" ? { pts: circlePts(h.cx, h.cy, h.r), circle: { cx: h.cx, cy: h.cy, r: h.r } } : { pts: h.pts })),
    };
  }
  if (p.shape === "rect") return { outer: [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]], holes: [] };
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  const b = basicGeom(p.shape, p.w, p.h, p.inner);
  return {
    outer: circlePts(cx, cy, p.w / 2),
    outerCircle: { cx, cy, r: p.w / 2 },
    holes: b.holes.map((h) => (h.kind === "circle" ? { pts: circlePts(cx, cy, h.r), circle: { cx, cy, r: h.r } } : { pts: [] })),
  };
}

// يبدي الحلقة من الرأس الأقرب للنقطة (ويفضّل الزوايا)
function rotateTo(pts: Pt[], from: Pt): Pt[] {
  let best = 0, bd = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = dist(pts[i], from);
    if (d < bd - 1e-6) { bd = d; best = i; }
  }
  return [...pts.slice(best), ...pts.slice(0, best)];
}

// اتجاه الخروج من الحد عند رأس: منصّف الزاوية، لبرة الشكل أو لجوه حسب النوع
function leadDir(pts: Pt[], i: number, outward: boolean): Pt {
  const n = pts.length, p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
  const u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]];
  const lu = Math.hypot(u[0], u[1]) || 1, lv = Math.hypot(v[0], v[1]) || 1;
  // العمود على كل ضلع (يمين الاتجاه)، والمجموع = المنصف
  let d: Pt = [u[1] / lu + v[1] / lv, -u[0] / lu - v[0] / lv];
  const ld = Math.hypot(d[0], d[1]);
  d = ld < 1e-9 ? [v[1] / lv, -v[0] / lv] : [d[0] / ld, d[1] / ld];
  // نتأكد إنه للجهة الصحيحة: نجرب نقطة صغيرة
  const probe: Pt = [p[0] + d[0] * 0.5, p[1] + d[1] * 0.5];
  const isIn = inside(probe, pts);
  return isIn === outward ? [-d[0], -d[1]] : d;
}

export function cutPath(placed: Placed[], opts: { kerf: number; lead: number; commonLine: boolean; geoms?: Record<string, Geom | null | undefined> }): CutPath {
  const shapes = placed.map((p) => placedShape(p, opts.geoms));
  // منو داخل فتحة منو
  const host = placed.map(() => -1 as number), hostHole = placed.map(() => -1 as number);
  shapes.forEach((s, i) => {
    const c = centroid(s.outer);
    const [x0, y0, x1, y1] = bbox(s.outer);
    shapes.forEach((t, j) => {
      if (i === j || host[i] >= 0) return;
      t.holes.forEach((h, k) => {
        if (host[i] >= 0 || h.pts.length < 3) return;
        const [hx0, hy0, hx1, hy1] = bbox(h.pts);
        if (x0 >= hx0 && y0 >= hy0 && x1 <= hx1 && y1 <= hy1 && inside(c, h.pts)) { host[i] = j; hostHole[i] = k; }
      });
    });
  });

  const contours: Contour[] = [];
  const rapids: [Pt, Pt][] = [];
  let head: Pt = [0, 0];
  const done = new Set<number>();
  const emit = (part: number, kind: Contour["kind"], pts0: Pt[], circle?: Contour["circle"]) => {
    if (pts0.length < 3) return;
    // اتجاه ثابت: الخارجي عكس عقارب الساعة على الشاشة، والفتحات معها (حتى يبقى الأثر بالسكراب)
    const ccw = area(pts0) > 0;
    let pts = kind === "outer" ? (ccw ? pts0 : [...pts0].reverse()) : ccw ? [...pts0].reverse() : pts0;
    pts = rotateTo(pts, kind === "hole" && circle ? [circle.cx, circle.cy] : head);
    const start = pts[0];
    let pierce: Pt;
    if (kind === "hole") {
      const c: Pt = circle ? [circle.cx, circle.cy] : centroid(pts);
      const room = dist(start, c);
      if (room <= opts.lead * 1.5) pierce = c; // فتحة صغيرة: الثقب بنصها
      else {
        const d = leadDir(pts, 0, false);
        pierce = [start[0] + d[0] * opts.lead, start[1] + d[1] * opts.lead];
        if (!inside(pierce, pts)) pierce = [start[0] + ((c[0] - start[0]) * opts.lead) / room, start[1] + ((c[1] - start[1]) * opts.lead) / room];
      }
    } else {
      const d = leadDir(pts, 0, true);
      pierce = [start[0] + d[0] * opts.lead, start[1] + d[1] * opts.lead];
    }
    rapids.push([head, pierce]);
    contours.push({ part, kind, pts, ...(circle ? { circle } : {}), pierce, start, len: circle ? 2 * Math.PI * circle.r : perim(pts) });
    head = start; // الحرقة ترجع لنقطة البداية بعد ما تكمل الدورة
  };
  const cutPart = (i: number) => {
    done.add(i);
    const s = shapes[i];
    // الفتحات: أقرب وحدة كل مرة، والقطع اللي بداخل الفتحة قبلها
    const left = s.holes.map((_, k) => k);
    while (left.length) {
      let bi = 0, bd = Infinity;
      left.forEach((k, idx) => {
        const d = dist(head, centroid(s.holes[k].pts.length ? s.holes[k].pts : s.outer));
        if (d < bd) { bd = d; bi = idx; }
      });
      const k = left.splice(bi, 1)[0];
      cutGroup(placed.map((_, j) => j).filter((j) => host[j] === i && hostHole[j] === k && !done.has(j)));
      emit(i, "hole", s.holes[k].pts, s.holes[k].circle);
    }
    emit(i, "outer", s.outer, s.outerCircle);
  };
  const cutGroup = (ids: number[]) => {
    const rest = [...ids];
    while (rest.length) {
      let bi = 0, bd = Infinity;
      rest.forEach((j, idx) => {
        const o = shapes[j].outer;
        const d = Math.min(...o.map((p) => dist(p, head)));
        if (d < bd) { bd = d; bi = idx; }
      });
      cutPart(rest.splice(bi, 1)[0]);
    }
  };
  cutGroup(placed.map((_, i) => i).filter((i) => host[i] < 0));

  // الحواف المشتركة: أضلاع أفقية/عمودية لقطعتين، المسافة بينهن = خط القص، ومتداخلة بالطول
  const common: [Pt, Pt][] = [];
  let commonLen = 0;
  if (opts.commonLine) {
    type Seg = { i: number; vert: boolean; at: number; a: number; b: number; side: 1 | -1 };
    const segs: Seg[] = [];
    shapes.forEach((s, i) => {
      if (s.outerCircle) return;
      const o = s.outer;
      for (let k = 0; k < o.length; k++) {
        const p = o[k], q = o[(k + 1) % o.length];
        if (Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[1] - q[1]) > 1) {
          // جهة المادة: يمين أو يسار الضلع
          const mid: Pt = [p[0] + 0.5, (p[1] + q[1]) / 2];
          segs.push({ i, vert: true, at: p[0], a: Math.min(p[1], q[1]), b: Math.max(p[1], q[1]), side: inside(mid, o) ? 1 : -1 });
        } else if (Math.abs(p[1] - q[1]) < 0.01 && Math.abs(p[0] - q[0]) > 1) {
          const mid: Pt = [(p[0] + q[0]) / 2, p[1] + 0.5];
          segs.push({ i, vert: false, at: p[1], a: Math.min(p[0], q[0]), b: Math.max(p[0], q[0]), side: inside(mid, o) ? 1 : -1 });
        }
      }
    });
    const tol = 0.6;
    for (const s of segs) {
      if (s.side !== -1) continue; // الضلع اللي مادته على يساره/فوگه، نطابقه ويا اللي مادته بالجهة الثانية
      for (const t of segs) {
        if (t.i === s.i || t.vert !== s.vert || t.side !== 1) continue;
        if (Math.abs(t.at - s.at - opts.kerf) > tol) continue;
        const a = Math.max(s.a, t.a), b = Math.min(s.b, t.b);
        if (b - a < 20) continue;
        commonLen += b - a;
        const m = s.at + opts.kerf / 2;
        common.push(s.vert ? [[m, a], [m, b]] : [[a, m], [b, m]]);
      }
    }
  }
  const cutLen = contours.reduce((s, c) => s + c.len, 0);
  return { contours, rapids, common, cutLen, commonLen, rapidLen: rapids.reduce((s, [a, b]) => s + dist(a, b), 0), pierces: contours.length };
}
