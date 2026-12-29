// ترتيب قطع الأنابيب والمقاطع على أطوال البايبات (Nesting خطي، مسألة قص الأطوال)
// الطريقة: لكل بايب نلگه أحسن تعبئة (Knapsack محدود بالعدد، بدقة 1 ملم)، ونكرر نفس النمط على بايبات
// ثانية ما دام العدد يكفي. البقايا بالمخزن تدخل بالمنافسة ويا أفضلية بسيطة حتى تنستهلك قبل البايب الجديد،
// وإذا خلص المخزن نختار من الأطوال القياسية للشراء.
// كل قطعة تاخذ طولها + عرض خط القص. أول البايب ينقص منه "قص الرأس" (تعديل الوجه)، وآخره منطقة
// الفكوك اللي ما توصلها الحرقة ("ذيل الماكنة")، فتبقى ويا البقية.

export type TubePart = { name: string; len: number; qty: number };
export type TubeStock = { len: number; qty: number | null; label?: string; remnant?: boolean }; // qty فارغ = نشتري حسب الحاجة
export type TubeOpts = { kerf: number; head: number; tail: number; minRemnant: number };
export type Cut = { name: string; len: number };
export type Bar = { stock: number; len: number; cuts: Cut[]; used: number; left: number; buy: boolean; remnant: boolean };
export type BarGroup = Bar & { count: number };
export type TubeResult = { bars: Bar[]; groups: BarGroup[]; unplaced: { name: string; len: number; qty: number }[] };

// أحسن تعبئة لطول معين: يرجع عدد كل نوع. القيمة = الطول^power، فالـ power الأكبر يفضّل القطع الطويلة
// (حتى ما تبقى القطع الطويلة للآخر وتنحط اثنين اثنين ويبقى هدر كبير)
function bestFill(cap: number, types: { len: number; left: number }[], kerf: number, power: number): number[] {
  const C = Math.floor(cap);
  const counts = types.map(() => 0);
  if (C <= 0) return counts;
  // نفكك كل نوع لحزم 1، 2، 4... حتى الـ DP يبقى سريع
  const items: { t: number; n: number; w: number; v: number }[] = [];
  types.forEach((ty, t) => {
    const w = Math.ceil(ty.len + kerf);
    let k = Math.min(ty.left, Math.floor(C / Math.max(1, w)));
    for (let n = 1; k > 0; n *= 2) {
      const take = Math.min(n, k);
      items.push({ t, n: take, w: w * take, v: take * Math.pow(ty.len, power) });
      k -= take;
    }
  });
  if (!items.length) return counts;
  const best = new Float64Array(C + 1).fill(-1);
  best[0] = 0;
  const choice: Uint8Array[] = [];
  for (const it of items) {
    const took = new Uint8Array(C + 1);
    for (let c = C; c >= it.w; c--) {
      const v = best[c - it.w];
      if (v >= 0 && v + it.v > best[c] + 1e-9) {
        best[c] = v + it.v;
        took[c] = 1;
      }
    }
    choice.push(took);
  }
  let c = 0;
  for (let k = 1; k <= C; k++) if (best[k] > best[c] + 1e-9) c = k;
  // نرجع للخلف: كل حزمة غيّرت أحسن قيمة لهذا الطول
  for (let i = items.length - 1; i >= 0 && c > 0; i--) {
    if (choice[i][c]) {
      counts[items[i].t] += items[i].n;
      c -= items[i].w;
    }
  }
  return counts;
}

// نجرب أكثر من طريقة ونختار اللي تشتري أقل، وبعدين تستهلك أقل طول
export function nestTubes(parts: TubePart[], stocks: TubeStock[], o: TubeOpts): TubeResult {
  let best: TubeResult | null = null;
  let bestKey: number[] = [];
  for (const power of [1, 1.3, 2, 3]) {
    const r = nestOnce(parts, stocks, o, power);
    const key = [
      r.unplaced.reduce((a, u) => a + u.qty, 0),
      r.bars.filter((b) => b.buy).reduce((a, b) => a + b.len, 0),
      r.bars.reduce((a, b) => a + b.len, 0),
      -Math.max(0, ...r.bars.map((b) => b.left)), // بالتعادل: بقية وحدة كبيرة أحسن من كم بقية صغيرة
    ];
    const i = key.findIndex((v, j) => v !== bestKey[j]);
    if (!best || (i >= 0 && key[i] < bestKey[i])) {
      best = r;
      bestKey = key;
    }
  }
  return best!;
}

function nestOnce(parts: TubePart[], stocks: TubeStock[], o: TubeOpts, power: number): TubeResult {
  // نجمع القطع بنفس الطول
  const byLen = new Map<string, { name: string; len: number; left: number }>();
  for (const p of parts) {
    const len = Math.round(Number(p.len) * 10) / 10, qty = Math.max(0, Math.round(Number(p.qty)));
    if (!(len > 0) || !qty) continue;
    const k = `${p.name}|${len}`;
    const e = byLen.get(k) ?? { name: p.name || `${len}`, len, left: 0 };
    e.left += qty;
    byLen.set(k, e);
  }
  const types = [...byLen.values()].sort((a, b) => b.len - a.len);
  const avail = stocks.map((s) => (s.qty === null ? Infinity : Math.max(0, s.qty)));
  const bars: Bar[] = [];
  const kerf = Math.max(0, o.kerf);
  const capOf = (L: number) => L - Math.max(0, o.head) - Math.max(0, o.tail) + kerf; // آخر قطعة ما تحتاج قصة بعدها لو وصلت للذيل

  for (let guard = 0; guard < 100000 && types.some((t) => t.left > 0); guard++) {
    let best: { si: number; counts: number[]; score: number; used: number } | null = null;
    const tryStock = (s: TubeStock, si: number) => {
      if (avail[si] <= 0) return;
      const counts = bestFill(capOf(s.len), types.map((t) => ({ len: t.len, left: t.left })), kerf, power);
      const used = counts.reduce((a, n, i) => a + n * types[i].len, 0);
      if (!used) return;
      let score = used / s.len;
      if (s.remnant) score *= 1.05;
      if (!best || score > best.score + 1e-9) best = { si, counts, score, used };
    };
    // المخزن أولاً، والشراء بس إذا ما بقى بالمخزن شي ينفع
    stocks.forEach((s, si) => s.qty !== null && tryStock(s, si));
    if (!best) stocks.forEach((s, si) => s.qty === null && tryStock(s, si));
    if (!best) break;
    const b = best as { si: number; counts: number[]; score: number; used: number };
    const s = stocks[b.si];
    // نكرر نفس النمط ما دام العدد والمخزن يكفون
    let reps = Math.min(avail[b.si], ...b.counts.map((n, i) => (n ? Math.floor(types[i].left / n) : Infinity)));
    if (!Number.isFinite(reps)) reps = 1;
    reps = Math.max(1, Math.min(reps, 10000));
    const cuts: Cut[] = [];
    b.counts.forEach((n, i) => { for (let k = 0; k < n; k++) cuts.push({ name: types[i].name, len: types[i].len }); });
    const cutLen = cuts.reduce((a, x) => a + x.len + kerf, 0);
    const left = Math.max(0, s.len - Math.max(0, o.head) - cutLen); // البقية ويا منطقة الفكوك
    for (let r = 0; r < reps; r++) bars.push({ stock: b.si, len: s.len, cuts, used: b.used, left, buy: s.qty === null, remnant: !!s.remnant });
    b.counts.forEach((n, i) => (types[i].left -= n * reps));
    avail[b.si] -= reps;
  }

  const groups: BarGroup[] = [];
  for (const bar of bars) {
    const key = `${bar.stock}|${bar.cuts.map((c) => `${c.name}:${c.len}`).join(",")}`;
    const g = groups.find((x) => `${x.stock}|${x.cuts.map((c) => `${c.name}:${c.len}`).join(",")}` === key);
    if (g) g.count++;
    else groups.push({ ...bar, count: 1 });
  }
  return { bars, groups, unplaced: types.filter((t) => t.left > 0).map((t) => ({ name: t.name, len: t.len, qty: t.left })) };
}

// وزن المتر الطولي للمقاطع الشائعة (كغم/م)، الكثافة 7.85 للحديد
export type Profile = { kind: "round" | "square" | "rect" | "custom"; a: number; b: number; t: number; kgm: number; density: number };
export function kgPerM(p: Profile): number {
  const d = p.density || 7.85, t = p.t;
  if (p.kind === "custom") return Math.max(0, p.kgm);
  if (!(t > 0)) return 0;
  if (p.kind === "round") return (Math.PI * (p.a - t) * t * d) / 1000;
  const B = p.a, H = p.kind === "square" ? p.a : p.b;
  return ((2 * (B + H) - 4 * t) * t * d) / 1000;
}
