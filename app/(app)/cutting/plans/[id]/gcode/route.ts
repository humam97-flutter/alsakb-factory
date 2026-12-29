import { kerfAt, leadAt, machineFor, mergeCutRates, parseSpeeds, speedAt, withTech } from "@/lib/cut-cost";
import { cutPath } from "@/lib/cut-path";
import { getCutSettings } from "@/lib/cutting";
import type { Geom } from "@/lib/dxf-import";
import { GCODE_POSTS, planGcode } from "@/lib/gcode";
import type { Placed } from "@/lib/nesting";
import { supabase } from "@/lib/supabase/server";

// تنزيل مخطط القص كبرنامج CNC (G-code) جاهز للماكنة، حسب نوع الكونترولر المختار بإعدادات القص
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await supabase();
  const { data: c } = await db.from("cut_plans").select("layout, order:work_orders(no), plate:plates(serial, grade, thickness, length_mm, width_mm)").eq("id", id).maybeSingle();
  if (!c) return new Response("not found", { status: 404 });
  const p = c.plate as unknown as { serial: number; grade: string; thickness: number; length_mm: number; width_mm: number };
  const o = c.order as unknown as { no: number };
  const placed = c.layout as Placed[];
  const { data: shapes } = await db.from("cut_parts").select("id, geometry").in("id", [...new Set(placed.map((x) => x.part_id))]).not("geometry", "is", null);
  const geoms = Object.fromEntries((shapes ?? []).map((x) => [x.id, x.geometry as Geom]));
  const [s, { data: st }] = await Promise.all([getCutSettings(), db.from("settings").select("cut_rates").eq("id", 1).maybeSingle()]);
  const rates = mergeCutRates(st?.cut_rates);
  const t = Number(p.thickness);
  const m = machineFor(rates, t);
  // نفس ترتيب القص اللي بالشاشة وبملف الـ DXF؛ كل قطعة تنقص بحدها الكامل
  const kerf = kerfAt(withTech(s, rates), t);
  const path = cutPath(placed, { kerf, lead: leadAt(rates, t), commonLine: false, geoms });
  // الجسور للقطع الصغيرة حتى ما تطيح أو تنگلب وتضرب الحرقة
  const tabParts = new Set(placed.flatMap((x, i) => (!rates.microjoint_max || Math.max(x.w, x.h) <= rates.microjoint_max ? [i] : [])));
  const code = planGcode(Number(p.width_mm), path, {
    post: rates.gcode_post,
    comp: rates.kerf_comp,
    kerf,
    tab: rates.microjoint_mm > 0 ? { mm: rates.microjoint_mm, parts: tabParts } : undefined,
    feed: speedAt(parseSpeeds(rates[`${m}_speed`]), t),
    pierceSec: 1 + rates[`${m}_pierce_s`] * t,
    title: `WO ${o.no} plate ${p.serial} ${p.grade} t${t} ${Number(p.length_mm)}x${Number(p.width_mm)}`,
  });
  const name = `WO${o.no}-plate${p.serial}-${String(p.grade).replace(/[^A-Za-z0-9]+/g, "")}-t${t}.${GCODE_POSTS[rates.gcode_post].ext}`;
  return new Response(code, { headers: { "Content-Type": "text/plain; charset=us-ascii", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
