// ترتيب القطع بشكلها الحقيقي (True-shape nesting)
// اللوح يتحول لشبكة خلايا صغيرة، وكل قطعة (بأربع اتجاهات: 0، 90، 180، 270) تتحول لخلايا مشغولة
// مع نص عرض خط القص حواليها. القطعة تنحط بأي مكان فارغ، حتى داخل فتحة قطعة ثانية، وبعدين
// تنزلق لليسار ولتحت لحد ما تلزگ بغيرها. هذا يخلي القطع غير المستطيلة تتداخل وحدة ويا الثانية.
// الخلايا تحسب بزيادة (أي خلية يلمسها الشكل تعتبر مشغولة) فالقطع ما تتداخل أبداً.
import { orient, type Geom, type Pt } from "./dxf-import";

export type Ang = number; // بالدرجات
export const ANGLES: Ang[] = [0, 90, 180, 270];

// زوايا التجربة لقطعة: الأربع الأساسية، وزوايا تخلي أطول أضلاع الغلاف المحدب أفقية
// (مثل القطعة المرسومة مايلة، أو المثلث اللي ضلعه المائل يلزگ بضلع مثلث ثاني)
export function anglesFor(g: Geom, extra: number): Ang[] {
  const out = new Set<number>(ANGLES);
  if (extra > 0) {
    const hull = convexHull(g.outer);
    const edges = hull
      .map((p, i) => { const q = hull[(i + 1) % hull.length]; return { len: Math.hypot(q[0] - p[0], q[1] - p[1]), th: (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI }; })
      .sort((x, y) => y.len - x.len);
    const longest = edges[0]?.len ?? 0;
    let added = 0;
    for (const e of edges) {
      if (added >= extra || e.len < longest * 0.25) break;
      const base = Math.round((((e.th % 90) + 90) % 90) * 10) / 10;
      if (base < 0.5 || base > 89.5) continue; // ضلع أفقي أو عمودي أصلاً
      if ([...out].some((v) => Math.abs((((v - base) % 90) + 90) % 90) < 1 || Math.abs((((v - base) % 90) + 90) % 90 - 90) < 1)) continue;
      for (const k of [0, 90, 180, 270]) out.add(base + k);
      added++;
    }
  }
  return [...out];
}

function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

// الشكل كحلقات مضلعة: الحد الخارجي والفتحات (الدوائر تتحول لمضلع)
function loopsOf(g: Geom): Pt[][] {
  const loops: Pt[][] = [g.outer];
  for (const h of g.holes) {
    if (h.kind === "poly") loops.push(h.pts);
    else {
      // مضلع داخل الدائرة: الفتحة تصغر شوية، فالحساب يبقى بالأمان
      const n = Math.max(12, Math.min(48, Math.ceil(h.r / 4)));
      loops.push(Array.from({ length: n }, (_, i) => [h.cx + h.r * Math.cos((2 * Math.PI * i) / n), h.cy + h.r * Math.sin((2 * Math.PI * i) / n)] as Pt));
    }
  }
  return loops;
}

// شكل للقطع اللي ما إلها رسم: مستطيل، قرص، حلقة
export function basicGeom(shape: string, w: number, h: number, inner?: number | null): Geom {
  if (shape === "circle" || shape === "ring") {
    const r = w / 2, n = Math.max(24, Math.min(72, Math.ceil(r / 6)));
    // الفرق بين المضلع والدائرة أقل من نص ملم، وهامش الخلايا يغطيه
    const outer = Array.from({ length: n }, (_, i) => [r + r * Math.cos((2 * Math.PI * i) / n), r + r * Math.sin((2 * Math.PI * i) / n)] as Pt);
    return { outer, holes: shape === "ring" && inner ? [{ kind: "circle", cx: r, cy: r, r: inner / 2 }] : [] };
  }
  return { outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] };
}

// ---------- شبكة البتات ----------
// كل صف وكل عمود مخزون كبتات، حتى نلگه أول/آخر خلية مشغولة بسرعة
class Bits {
  words: number;
  a: Uint32Array;
  constructor(public lines: number, public len: number) {
    this.words = Math.ceil(len / 32) || 1;
    this.a = new Uint32Array(lines * this.words);
  }
  // أول خلية مشغولة من from وطالع، أو len إذا ماكو
  next(line: number, from: number): number {
    if (from >= this.len) return this.len;
    const base = line * this.words;
    let w = from >> 5;
    let v = this.a[base + w] & (0xffffffff << (from & 31));
    while (true) {
      if (v) return Math.min(this.len, (w << 5) + (31 - Math.clz32(v & -v)));
      if (++w >= this.words) return this.len;
      v = this.a[base + w];
    }
  }
  // آخر خلية مشغولة قبل from، أو -1
  prev(line: number, from: number): number {
    if (from <= 0) return -1;
    const base = line * this.words;
    const last = from - 1;
    let w = last >> 5;
    const s = last & 31;
    let v = this.a[base + w] & (s === 31 ? 0xffffffff : (1 << (s + 1)) - 1);
    while (true) {
      if (v) return (w << 5) + (31 - Math.clz32(v));
      if (--w < 0) return -1;
      v = this.a[base + w];
    }
  }
  set(line: number, a: number, b: number) {
    const base = line * this.words;
    for (let i = a; i <= b; i++) this.a[base + (i >> 5)] |= 1 << (i & 31);
  }
}

type Run = [number, number]; // من، إلى (ضمناً)
export type Raster = { w: number; h: number; bw: number; bh: number; rows: Run[][]; cols: Run[][]; cells: number };

// تحويل الشكل (بعد التدوير) لخلايا: الخلية مشغولة إذا مركزها داخل المادة،
// أو قريب من حافة الشكل بأقل من نص خط القص + نص قطر الخلية
export function rasterize(g: Geom, ang: Ang, bw0: number, bh0: number, cell: number, kerf: number): Raster {
  const o = orient(g, ang, bw0, bh0);
  const bw = o.w, bh = o.h;
  const loops = loopsOf(g).map((l) => l.map(o.f));
  const off = kerf / 2;
  const w = Math.max(1, Math.ceil((bw + kerf) / cell)), h = Math.max(1, Math.ceil((bh + kerf) / cell));
  const grid = new Uint8Array(w * h);
  // داخل المادة: خط أفقي لكل صف وتقاطعاته مع الحلقات (زوجي/فردي يشيل الفتحات)
  for (let j = 0; j < h; j++) {
    const y = (j + 0.5) * cell - off;
    const xs: number[] = [];
    for (const l of loops)
      for (let i = 0, n = l.length; i < n; i++) {
        const [x1, y1] = l[i], [x2, y2] = l[(i + 1) % n];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil((xs[k] + off) / cell - 0.5)), b = Math.min(w - 1, Math.floor((xs[k + 1] + off) / cell - 0.5));
      for (let i = a; i <= b; i++) grid[j * w + i] = 1;
    }
  }
  // قرب الحواف
  const t = off + cell * Math.SQRT1_2 + 1e-6, t2 = t * t;
  for (const l of loops)
    for (let i = 0, n = l.length; i < n; i++) {
      const [x1, y1] = l[i], [x2, y2] = l[(i + 1) % n];
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy || 1;
      const i0 = Math.max(0, Math.floor((Math.min(x1, x2) - t + off) / cell)), i1 = Math.min(w - 1, Math.floor((Math.max(x1, x2) + t + off) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(y1, y2) - t + off) / cell)), j1 = Math.min(h - 1, Math.floor((Math.max(y1, y2) + t + off) / cell));
      for (let j = j0; j <= j1; j++)
        for (let ii = i0; ii <= i1; ii++) {
          if (grid[j * w + ii]) continue;
          const px = (ii + 0.5) * cell - off, py = (j + 0.5) * cell - off;
          const u = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L2));
          const ex = x1 + u * dx - px, ey = y1 + u * dy - py;
          if (ex * ex + ey * ey <= t2) grid[j * w + ii] = 1;
        }
    }
  const runs = (count: number, len: number, at: (a: number, b: number) => number) =>
    Array.from({ length: count }, (_, a) => {
      const out: Run[] = [];
      let s = -1;
      for (let b = 0; b <= len; b++) {
        const on = b < len && at(a, b) === 1;
        if (on && s < 0) s = b;
        if (!on && s >= 0) {
          out.push([s, b - 1]);
          s = -1;
        }
      }
      return out;
    });
  let cells = 0;
  for (const v of grid) cells += v;
  return { w, h, bw, bh, rows: runs(h, w, (j, i) => grid[j * w + i]), cols: runs(w, h, (i, j) => grid[j * w + i]), cells };
}

// ---------- اللوح ----------
export type ShapeItem = { key: string; angles: Ang[]; rasters: Partial<Record<Ang, Raster>>; area: number };
export type ShapeSpot = { item: ShapeItem; ang: Ang; x: number; y: number; w: number; h: number };

export class Sheet {
  rows: Bits;
  cols: Bits;
  spots: ShapeSpot[] = [];
  holes: [number, number][] = []; // نقاط بداية داخل فتحات القطع المرصوفة
  constructor(public W: number, public H: number, public cell: number) {
    this.rows = new Bits(H, W);
    this.cols = new Bits(W, H);
  }
  free(r: Raster, cx: number, cy: number) {
    if (cx < 0 || cy < 0 || cx + r.w > this.W || cy + r.h > this.H) return false;
    for (let j = 0; j < r.h; j++) for (const [a, b] of r.rows[j]) if (this.rows.next(cy + j, cx + a) <= cx + b) return false;
    return true;
  }
  // كم خلية تكدر تتحرك لليسار/لتحت بدون ما تلزگ
  private left(r: Raster, cx: number, cy: number) {
    let d = cx;
    for (let j = 0; j < r.h && d > 0; j++) for (const [a] of r.rows[j]) d = Math.min(d, cx + a - this.rows.prev(cy + j, cx + a) - 1);
    return d;
  }
  private down(r: Raster, cx: number, cy: number) {
    let d = cy;
    for (let i = 0; i < r.w && d > 0; i++) for (const [a] of r.cols[i]) d = Math.min(d, cy + a - this.cols.prev(cx + i, cy + a) - 1);
    return d;
  }
  settle(r: Raster, cx: number, cy: number): [number, number] {
    for (let k = 0; k < 60; k++) {
      const dl = this.left(r, cx, cy);
      cx -= dl;
      const dd = this.down(r, cx, cy);
      cy -= dd;
      if (!dl && !dd) break;
    }
    return [cx, cy];
  }
  put(item: ShapeItem, ang: Ang, r: Raster, cx: number, cy: number) {
    for (let j = 0; j < r.h; j++) for (const [a, b] of r.rows[j]) this.rows.set(cy + j, cx + a, cx + b);
    for (let i = 0; i < r.w; i++) for (const [a, b] of r.cols[i]) this.cols.set(cx + i, cy + a, cy + b);
    this.spots.push({ item, ang, x: cx, y: cy, w: r.w, h: r.h });
  }
  // نقاط البداية: الزاوية، وجنب وفوگ كل قطعة، وداخل الفتحات الكبيرة
  candidates(): [number, number][] {
    const out: [number, number][] = [[0, 0]];
    const ys = new Set<number>([0]);
    for (const s of this.spots) ys.add(s.y + s.h);
    for (const s of this.spots) {
      out.push([s.x + s.w, s.y], [s.x, s.y + s.h], [s.x + s.w, 0], [0, s.y + s.h]);
      for (const y of ys) if (y > s.y && y < s.y + s.h) out.push([s.x + s.w, y]);
    }
    out.push(...this.holes);
    return out;
  }
  // أحسن مكان: أقل امتداد لليمين (حتى يبقى طرف اللوح بقية كاملة)، بعدين الأوطأ
  best(item: ShapeItem) {
    let best: { ang: Ang; cx: number; cy: number; s1: number; s2: number } | null = null;
    const seen = new Set<number>();
    for (const [x0, y0] of this.candidates())
      for (let ai = 0; ai < item.angles.length; ai++) {
        const ang = item.angles[ai];
        const r = item.rasters[ang];
        if (!r || !this.free(r, x0, y0)) continue;
        const [cx, cy] = this.settle(r, x0, y0);
        const key = (cx * 64 + ai) * 100003 + cy;
        if (seen.has(key)) continue;
        seen.add(key);
        const s1 = cx + r.w, s2 = cy + r.h;
        if (!best || s1 < best.s1 || (s1 === best.s1 && s2 < best.s2)) best = { ang, cx, cy, s1, s2 };
      }
    return best;
  }
}

// يحسب مقاس الخلية حسب حجم اللوح: لوح 6000×2000 ← 5 ملم تقريباً
export function cellFor(L: number, W: number) {
  return Math.max(2, Math.round(Math.sqrt((L * W) / 480000) * 2) / 2);
}

// نقاط داخل فتحات القطعة (بإحداثيات الخلايا) حتى نجرب نحط قطع صغيرة جوه
export function holeStarts(g: Geom, ang: Ang, bw0: number, bh0: number, cell: number, kerf: number, cx: number, cy: number): [number, number][] {
  const out: [number, number][] = [];
  for (const h of g.holes) {
    const o = orient(g, ang, bw0, bh0);
    let rp: Pt[];
    if (h.kind === "circle") {
      const c = o.f([h.cx, h.cy]);
      rp = [[c[0] - h.r, c[1] - h.r], [c[0] + h.r, c[1] + h.r]];
    } else rp = h.pts.map(o.f);
    const minX = Math.min(...rp.map((p) => p[0])), minY = Math.min(...rp.map((p) => p[1]));
    const maxX = Math.max(...rp.map((p) => p[0])), maxY = Math.max(...rp.map((p) => p[1]));
    if (maxX - minX < 4 * cell || maxY - minY < 4 * cell) continue;
    out.push([cx + Math.ceil((minX + kerf / 2) / cell), cy + Math.ceil((minY + kerf / 2) / cell)]);
  }
  return out;
}
