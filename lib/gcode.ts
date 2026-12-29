// برنامج CNC (G-code) لمخطط القص، من نفس مسار القص اللي ينرسم بالشاشة
// الوحدة ملم، إحداثيات مطلقة، ونقطة الأصل زاوية اللوح السفلى اليسرى (مثل ملف الـ DXF)
// كل حد: تنقل سريع لنقطة الثقب ← تشغيل الحرقة ← خط الدخول ← الدورة كاملة ← إطفاء
// الدوائر تنكتب أقواس حقيقية (G02/G03) بنصّين، لأن بعض الكونترولرات ما تقبل دائرة كاملة بأمر واحد
// تعويض خط القص (kerf):
//   program: البرنامج يزيح المسار نص عرض الخط لجهة السكراب، فالقطعة تطلع بقياسها بالضبط (الأسلم للبلازما ويا THC)
//   controller: المسار على حد القطعة ويا G41/G42، والماكنة تزيح بقيمة الـ kerf المضبوطة عليها
//   none: المسار على حد القطعة بدون إزاحة (القطعة تصغر نص عرض الخط من كل جهة)
import type { CutPath } from "./cut-path";
import type { Pt } from "./dxf-import";

export type GcodePost = "m07" | "mach" | "plasmac";
export type KerfComp = "program" | "controller" | "none";

export const GCODE_POSTS: Record<GcodePost, { label: string; ext: string }> = {
  m07: { label: "كونترولر صيني عام: Fangling / Starfire / StarCut (M07 تشغيل، M08 إطفاء)", ext: "nc" },
  mach: { label: "Mach3 / Mach4 (M03 تشغيل، M05 إطفاء)", ext: "tap" },
  plasmac: { label: "LinuxCNC QtPlasmaC", ext: "ngc" },
};
export const KERF_COMP: Record<KerfComp, string> = {
  program: "البرنامج يعوّض خط القص (ينصح بيه)",
  controller: "الماكنة تعوّض (G41/G42)",
  none: "بدون تعويض",
};

type Post = { header: string[]; on: string[]; off: string[]; footer: string[]; dwell: ((s: number) => string) | null; feed: (f: number) => string; comments: boolean };

const POSTS: Record<GcodePost, Post> = {
  // أغلب كونترولرات البلازما الصينية: وقت الثقب وارتفاع الحرقة يتضبطون بالكونترولر نفسه
  m07: { header: ["G21", "G90", "G40"], on: ["M07"], off: ["M08"], footer: ["M02"], dwell: null, feed: (f) => `F${f}`, comments: false },
  mach: { header: ["G21", "G90", "G40", "G17", "G91.1"], on: ["M03"], off: ["M05"], footer: ["M05", "M30"], dwell: (s) => `G04 P${fmt(s)}`, feed: (f) => `F${f}`, comments: true },
  // PlasmaC: السرعة من جدول المواد بالماكنة، والثقب يديره PlasmaC
  plasmac: { header: ["G21 G40 G49 G64 P0.1 G80 G90 G92.1 G94 G97"], on: ["M03 $0 S1"], off: ["M05 $0"], footer: ["M02"], dwell: null, feed: () => "F#<_hal[plasmac.cut-feed-rate]>", comments: true },
};

const fmt = (n: number) => {
  const v = Math.round(n * 1000) / 1000;
  return (Object.is(v, -0) ? 0 : v).toString();
};

// المساحة بإشارة: موجب = عكس عقارب الساعة (بإحداثيات الماكنة، y لفوق)
const signedArea = (pts: Pt[]) => pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0) / 2;

// إزاحة مضلع مغلق بمسافة d لبرة (d سالب = لجوه)، بطريقة المنصّف ويا حد للزوايا الحادة
export function offsetPoly(pts: Pt[], d: number): Pt[] {
  const n = pts.length;
  if (n < 3 || Math.abs(d) < 1e-9) return pts;
  const ccw = signedArea(pts) > 0;
  const normal = (a: Pt, b: Pt): Pt => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    // العمود للبرة: لليمين إذا الدوران عكس عقارب الساعة
    return ccw ? [dy / l, -dx / l] : [-dy / l, dx / l];
  };
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], p = pts[i], b = pts[(i + 1) % n];
    const n1 = normal(a, p), n2 = normal(p, b);
    const dot = n1[0] * n2[0] + n1[1] * n2[1];
    // الزاوية الحادة جداً: نحد الطول حتى ما تطلع شوكة طويلة (أقصى 4 أضعاف المسافة)
    const k = Math.min(4, 1 / Math.max(0.0625, (1 + dot) / 2));
    const m: Pt = [n1[0] + n2[0], n1[1] + n2[1]];
    const lm = Math.hypot(m[0], m[1]);
    if (lm < 1e-9) out.push([p[0] + n1[0] * d, p[1] + n1[1] * d]);
    else {
      const s = Math.sqrt(k) * d; // طول الإزاحة على المنصّف = d / cos(نص الزاوية)
      out.push([p[0] + (m[0] / lm) * s, p[1] + (m[1] / lm) * s]);
    }
  }
  return out;
}

export function planGcode(
  W: number,
  path: CutPath,
  opts: { post: GcodePost; comp: KerfComp; kerf: number; feed: number; pierceSec: number; title: string; tab?: { mm: number; parts: Set<number> } },
) {
  const post = POSTS[opts.post] ?? POSTS.m07;
  const out: string[] = [];
  const Y = (y: number) => W - y; // الشاشة y لجوه، والماكنة y لفوق
  const P = (p: Pt): Pt => [p[0], Y(p[1])];
  const xy = (p: Pt) => `X${fmt(p[0])} Y${fmt(p[1])}`;
  const comment = (s: string) => {
    if (post.comments) out.push(`(${s.replace(/[^\x20-\x7e]/g, "").replace(/[()]/g, "").trim()})`);
  };
  const half = opts.comp === "program" ? Math.max(0, opts.kerf) / 2 : 0;
  const feed = Math.max(1, Math.round(opts.feed));

  if (opts.post === "m07") out.push("%");
  comment(opts.title || "cut plan");
  comment(`kerf ${fmt(opts.kerf)} comp ${opts.comp} feed ${feed}${opts.tab ? ` microjoint ${fmt(opts.tab.mm)}` : ""}`);
  out.push(...post.header);

  let n = 0;
  for (const c of path.contours) {
    const hole = c.kind === "hole";
    const sign = hole ? -1 : 1; // الحد الخارجي يتزاح لبرة، والفتحة لجوه (لجهة السكراب)
    const pierce = P(c.pierce);
    if (c.kind === "outer") comment(`part ${++n}`);

    let loop: Pt[];
    let arc: { cx: number; cy: number; r: number } | null = null;
    if (c.circle) {
      const cx = c.circle.cx, cy = Y(c.circle.cy);
      const r = Math.max(0.1, c.circle.r + sign * half);
      const s0 = P(c.start);
      const a = Math.atan2(s0[1] - cy, s0[0] - cx);
      loop = [[cx + r * Math.cos(a), cy + r * Math.sin(a)]];
      arc = { cx, cy, r };
    } else {
      loop = offsetPoly(c.pts.map(P), sign * half);
    }
    const start = loop[0];

    // اتجاه الدوران بإحداثيات الماكنة، ومنه جهة المادة لتعويض الماكنة
    const ccw = arc ? signedArea(c.pts.map(P)) > 0 : signedArea(loop) > 0;
    // الحد الخارجي: القطعة جوه الحلقة. عكس عقارب الساعة ← القطعة يسار الحرقة ← الحرقة تتزاح لليمين G42
    // الفتحة: القطعة برة الحلقة، فبالعكس
    const g4x = (hole ? ccw : !ccw) ? "G41" : "G42";

    out.push(`G00 ${xy(pierce)}`);
    out.push(...post.on);
    if (post.dwell && opts.pierceSec > 0) out.push(post.dwell(opts.pierceSec));
    out.push(`G01 ${opts.comp === "controller" ? `${g4x} ` : ""}${xy(start)} ${post.feed(feed)}`);
    // الجسر (Micro-joint): الحد الخارجي للقطعة الصغيرة ما يكمل آخر كم ملم، فتبقى ماسكة باللوح لحد ما تنكسر باليد
    const tab = !hole && opts.tab && opts.tab.mm > 0 && opts.tab.parts.has(c.part) ? opts.tab.mm : 0;
    if (arc) {
      // نصين قوس: I و J نسبة لنقطة البداية الحالية
      const g = ccw ? "G03" : "G02";
      const opp: Pt = [2 * arc.cx - start[0], 2 * arc.cy - start[1]];
      out.push(`${g} ${xy(opp)} I${fmt(arc.cx - start[0])} J${fmt(arc.cy - start[1])}`);
      const da = tab && tab < Math.PI * arc.r ? tab / arc.r : 0;
      const a0 = Math.atan2(start[1] - arc.cy, start[0] - arc.cx) + (ccw ? 1 : -1) * (2 * Math.PI - da);
      const end: Pt = da ? [arc.cx + arc.r * Math.cos(a0), arc.cy + arc.r * Math.sin(a0)] : start;
      out.push(`${g} ${xy(end)} I${fmt(arc.cx - opp[0])} J${fmt(arc.cy - opp[1])}`);
    } else {
      const ring = [...loop, start];
      let left = ring.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - ring[i - 1][0], q[1] - ring[i - 1][1]) : 0), 0) - tab;
      if (left <= 0) left = Infinity; // قطعة أصغر من الجسر: تنقص كاملة
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1], b = ring[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (d >= left) {
          out.push(`G01 ${xy([a[0] + ((b[0] - a[0]) * left) / d, a[1] + ((b[1] - a[1]) * left) / d])}`);
          break;
        }
        left -= d;
        out.push(`G01 ${xy(b)}`);
      }
    }
    out.push(...post.off);
    if (opts.comp === "controller") out.push("G40");
  }
  out.push("G00 X0 Y0");
  out.push(...post.footer);
  if (opts.post === "m07") out.push("%");
  return out.join("\r\n") + "\r\n";
}
