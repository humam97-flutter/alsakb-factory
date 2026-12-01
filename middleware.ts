import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { homeFor, sectionFor, toAccess, type AccessRow } from "./lib/perms";

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const client = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const {
    data: { user },
  } = await client.auth.getUser();
  const isLogin = request.nextUrl.pathname.startsWith("/login");
  if (!user && !isLogin) return NextResponse.redirect(new URL("/login", request.url));
  if (user && isLogin && !request.nextUrl.searchParams.has("error")) return NextResponse.redirect(new URL("/", request.url));

  // صلاحية القسم: تنفحص هنا لكل طلب (فتح صفحة أو حفظ نموذج)، مو بس بالقائمة
  const path = request.nextUrl.pathname;
  const section = user && !isLogin && !path.startsWith("/api/") ? sectionFor(path) : null;
  if (section) {
    const { data, error } = await client.rpc("my_access");
    // بدون ملف 0028 أو بدون ملف شخصي: تبقى فحوصات الصفحات القديمة
    if (!error && data) {
      const access = toAccess(data as AccessRow);
      if (!access.keys.has(section.key)) {
        const home = homeFor(access);
        if (home !== path) {
          const url = new URL(home, request.url);
          if (path !== "/") url.searchParams.set("error", "ليس لديك صلاحية لهذه الصفحة.");
          const res = NextResponse.redirect(url);
          response.cookies.getAll().forEach((c) => res.cookies.set(c));
          return res;
        }
      }
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|sw.js|offline.html|api/cron).*)"],
};
