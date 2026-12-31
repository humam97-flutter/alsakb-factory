import { NextResponse } from "next/server";
import { getAccess, getMe } from "@/lib/auth";
import { navBadges } from "@/lib/badges";
import { supabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// القائمة الجانبية تسأل هنا كل ما تنفتح صفحة، حتى الأرقام تتحدث بدون تحديث كامل
export async function GET() {
  const me = await getMe();
  const access = await getAccess();
  const badges = await navBadges(await supabase(), me.role, access);
  return NextResponse.json(badges, { headers: { "Cache-Control": "no-store" } });
}
