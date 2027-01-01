import Link from "next/link";
import { Suspense } from "react";
import { Enhance } from "@/components/enhance";
import { Icon } from "@/components/icons";
import { PageTitle, Sidebar, type NavGroup } from "@/components/nav";
import { Mark } from "@/components/letterhead";
import { getAlerts } from "@/lib/alerts";
import { navBadges } from "@/lib/badges";
import { getBrand } from "@/lib/brand";
import { getAccess, getMe, type Me } from "@/lib/auth";
import { SECTIONS } from "@/lib/perms";
import { ROLE } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { signOut } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const r = me.role;
  // التنبيهات تتحمل بالخلفية (Suspense) حتى ما تأخر فتح الصفحة
  const [brand, access] = await Promise.all([getBrand(), getAccess()]);
  // أرقام الشغلات المفتوحة جنب الأقسام (طلبات تنتظر موافقة...)، والقائمة تحدّثها بنفسها بعدين
  const badges = await navBadges(await supabase(), r, access).catch(() => ({}));
  // القائمة من نفس جدول الأقسام اللي تنفحص بيه الصلاحيات (lib/perms.ts)
  const groups: NavGroup[] = SECTIONS.map((g) => ({
    title: g.title,
    icon: g.icon,
    items: g.items
      .filter((it) => access.keys.has(it.key) && (it.key !== "tasks" || !!access.workerId || access.ownOnly))
      .map(({ href, label, icon }) => ({ href, label, icon })),
  })).filter((g) => g.items.length);
  const initials = me.full_name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");

  return (
    <div className="shell">
      <Sidebar
        groups={groups}
        badges={badges}
        brand={
          <Link href="/" className="brand-link">
            <Mark logo={brand.logo} />
            <span>
              <b>{brand.name}</b>
              <small>نظام إدارة المعمل</small>
            </span>
          </Link>
        }
        footer={
          <div className="me">
            <span className="avatar" aria-hidden="true">{initials}</span>
            <span className="me-txt">
              <b>{me.full_name}</b>
              <small>{access.jobName ?? ROLE[r]}</small>
            </span>
            <form action={signOut}>
              <button type="submit" className="icon-btn" aria-label="تسجيل الخروج" title="تسجيل الخروج">
                <Icon name="logout" size={18} />
              </button>
            </form>
          </div>
        }
      />
      <div className="content">
        <header className="topbar noprint">
          <PageTitle groups={groups} />
          <Suspense fallback={<BellLink />}>
            <Bell me={me} />
          </Suspense>
        </header>
        <main className="wrap">{children}</main>
      </div>
      <Suspense>
        <Enhance />
      </Suspense>
    </div>
  );
}

function BellLink({ count = 0, bad = 0 }: { count?: number; bad?: number }) {
  return (
    <Link href="/alerts" className={`bell ${bad ? "has-bad" : count ? "has" : ""}`} aria-label={`التنبيهات: ${count}`} title="التنبيهات">
      <Icon name="bell" />
      {count > 0 && <span className="badge">{count}</span>}
    </Link>
  );
}

async function Bell({ me }: { me: Me }) {
  const alerts = await getAlerts(me);
  return <BellLink count={alerts.length} bad={alerts.filter((a) => a.level === "bad").length} />;
}
