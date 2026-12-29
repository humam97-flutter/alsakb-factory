// فحص مخطط القص بعد التعديل اليدوي: كل قطعة داخل حدود اللوح، وما تتداخل ويا غيرها،
// وبين كل قطعتين عرض خط القص على الأقل. القطعة اللي بداخل فتحة قطعة ثانية تنفحص ويا حدود الفتحة.
import { placedShape } from "./cut-path";
import type { Geom, Pt } from "./dxf-import";
import type { Placed, Rect } from "./nesting";

type Shape = ReturnType<typeof placedShape>;
type Box = [number, number, number, number];

const bbox = (pts: Pt[]): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
};
function inside(p: Pt, poly: Pt[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function ptSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function cross(a: Pt, b: Pt, c: Pt) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function segSeg(a: Pt, b: Pt, c: Pt, d: Pt) {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(ptSeg(a, c, d), ptSeg(b, c, d), ptSeg(c, a, b), ptSeg(d, a, b));
}
// أقل مسافة بين حدين مغلقين (نوقف أول ما تنزل تحت الحد)
function gap(A: Pt[], B: Pt[], stop: number) {
  let m = Infinity;
  const bb = bbox(B);
  for (let i = 0; i < A.length; i++) {
    const a = A[i], b = A[(i + 1) % A.length];
    // ضلع بعيد عن الشكل الثاني ما نحسبه
    if (Math.max(a[0], b[0]) < bb[0] - stop || Math.min(a[0], b[0]) > bb[2] + stop || Math.max(a[1], b[1]) < bb[1] - stop || Math.min(a[1], b[1]) > bb[3] + stop) continue;
    for (let j = 0; j < B.length; j++) {
      m = Math.min(m, segSeg(a, b, B[j], B[(j + 1) % B.length]));
      if (m < stop) return m;
    }
  }
  return m;
}

export type Problem = { i: number; why: string };

export function checkLayout(placed: Placed[], geoms: Record<string, Geom | null | undefined> | undefined, L: number, W: number, edge: number, kerf: number): Problem[] {
  const shapes: Shape[] = placed.map((p) => placedShape(p, geoms));
  const boxes = shapes.map((s) => bbox(s.outer));
  const out: Problem[] = [];
  const bad = new Set<number>();
  const flag = (i: number, why: string) => {
    if (bad.has(i)) return;
    bad.add(i);
    out.push({ i, why });
  };
  const tol = 0.05; // سماحية التقريب
  const need = Math.max(0, kerf - tol);
  boxes.forEach((b, i) => {
    if (b[0] < edge - tol || b[1] < edge - tol || b[2] > L - edge + tol || b[3] > W - edge + tol) flag(i, "طالعة برة حدود اللوح المستغلة");
  });
  for (let i = 0; i < shapes.length; i++)
    for (let j = i + 1; j < shapes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a[2] + kerf < b[0] || b[2] + kerf < a[0] || a[3] + kerf < b[1] || b[3] + kerf < a[1]) continue;
      // وحدة داخل فتحة الثانية؟
      const hostHole = (h: Shape, g: Shape) => h.holes.find((hl) => hl.pts.length > 2 && inside(g.outer[0], hl.pts));
      const hj = hostHole(shapes[i], shapes[j]), hi = hostHole(shapes[j], shapes[i]);
      if (hj || hi) {
        const [inner, hole, k] = hj ? [shapes[j], hj, j] : [shapes[i], hi!, i];
        if (inner.outer.some((p) => !inside(p, hole.pts)) || gap(inner.outer, hole.pts, need) < need) flag(k, "قريبة من حافة الفتحة أو طالعة منها");
        continue;
      }
      const A = shapes[i].outer, B = shapes[j].outer;
      if (inside(A[0], B) || inside(B[0], A) || gap(A, B, need) < need) {
        flag(i, `متداخلة أو قريبة من ${placed[j].name}`);
        flag(j, `متداخلة أو قريبة من ${placed[i].name}`);
      }
    }
  return out;
}

// البقايا بعد التعديل اليدوي: الشريط اللي يمين آخر قطعة بطول اللوح، والشريط اللي فوگ القطع
export function stripRemnants(placed: Placed[], geoms: Record<string, Geom | null | undefined> | undefined, L: number, W: number, kerf: number, minRemnant: number): Rect[] {
  if (!placed.length) return L >= minRemnant && W >= minRemnant ? [{ x: 0, y: 0, w: L, h: W }] : [];
  const boxes = placed.map((p) => bbox(placedShape(p, geoms).outer));
  const right = Math.min(L, Math.max(...boxes.map((b) => b[2])) + kerf);
  const top = Math.min(W, Math.max(...boxes.map((b) => b[3])) + kerf);
  const out: Rect[] = [];
  if (L - right >= minRemnant && W >= minRemnant) out.push({ x: right, y: 0, w: L - right, h: W });
  const tw = out.length ? right : L;
  if (W - top >= minRemnant && tw >= minRemnant) out.push({ x: 0, y: top, w: tw, h: W - top });
  return out;
}
