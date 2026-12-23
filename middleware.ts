import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ME_HEADER, homeFor, sectionFor, toAccess, type AccessRow } from "./lib/perms";

export async function middleware(request: NextRequest) {
  // هذا الرأس يكتبه الـ middleware بس، فنشيل أي نسخة جاية من المتصفح
  request.headers.delete(ME_HEADER);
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
  const path = request.nextUrl.pathname;
  const isLogin = path.startsWith("/login");
  const isApi = path.startsWith("/api/");

  // طلب واحد بدل اثنين: دالة my_access تتحقق من التوكن (قاعدة البيانات ترفض التوكن المزور أو المنتهي)
  // وترجع المستخدم وصلاحياته سوية. إذا فشلت لأي سبب نرجع للفحص الكامل عند Supabase.
  const {
    data: { session },
  } = await client.auth.getSession();
  let loggedIn = false;
  let row: AccessRow | null = null;
  if (session && !isApi && !isLogin) {
    const { data, error } = await client.rpc("my_access");
    if (!error) {
      loggedIn = true;
      row = (data as AccessRow | null) ?? null;
    }
  }
  if (session && !loggedIn) {
    const {
      data: { user },
    } = await client.auth.getUser();
    loggedIn = !!user;
  }

  if (!loggedIn && !isLogin) return NextResponse.redirect(new URL("/login", request.url));
  if (loggedIn && isLogin && !request.nextUrl.searchParams.has("error")) return NextResponse.redirect(new URL("/", request.url));

  if (row) {
    // صلاحية القسم: تنفحص هنا لكل طلب (فتح صفحة أو حفظ نموذج)، مو بس بالقائمة
    const section = sectionFor(path);
    if (section) {
      const access = toAccess(row);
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
    // نمرر المستخدم للصفحة حتى ما تعيد نفس الطلبات (lib/auth.ts)
    if (row.id) {
      request.headers.set(ME_HEADER, encodeURIComponent(JSON.stringify(row)));
      const res = NextResponse.next({ request });
      response.cookies.getAll().forEach((c) => res.cookies.set(c));
      return res;
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|icon-192.png|icon-512.png|apple-icon.png|icon-maskable-512.png|manifest.webmanifest|sw.js|offline.html|api/cron).*)"],
};
