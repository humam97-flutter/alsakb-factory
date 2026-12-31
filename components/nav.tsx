"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { NavBadges } from "@/lib/badges";
import { Icon } from "./icons";

export type NavItem = { href: string; label: string; icon: string };
export type NavGroup = { title?: string; icon?: string; items: NavItem[] };

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
// أطول رابط يطابق المسار، حتى /tools/weight ما يأشر على قسم ثاني
const bestHref = (path: string, items: NavItem[]) => items.filter((i) => isActive(path, i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
// إزالة التشكيل والهمزات حتى «اصول» تلكى «الأصول»
const norm = (t: string) => t.replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
const OPEN_KEY = "nav-open";
const MINI_KEY = "nav-mini";

// القائمة الجانبية: فئات تنفتح وتنسد، بحث بالأقسام، وتصغير لأيقونات. بالموبايل تصير درج ينفتح من زر القائمة
// المحتوى جاي مفلتر حسب صلاحية الشخص من الـ layout، فكل واحد يشوف فئاته وأقسامه فقط
export function Sidebar({ groups, brand, footer, badges: initial = {} }: { groups: NavGroup[]; brand: React.ReactNode; footer: React.ReactNode; badges?: NavBadges }) {
  const path = usePathname();
  const badges = useBadges(initial, path);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [mini, setMini] = useState(false);
  const [shut, setShut] = useState<Set<string>>(new Set());
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    try {
      setShut(new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")));
      setMini(localStorage.getItem(MINI_KEY) === "1");
    } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("side-mini", mini);
  }, [mini]);
  const all = groups.flatMap((g) => g.items);
  const current = bestHref(path, all);
  const toggle = (t: string) => {
    const n = new Set(shut);
    if (n.has(t)) n.delete(t);
    else n.add(t);
    setShut(n);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...n])); } catch {}
  };
  const flipMini = () => {
    setMini(!mini);
    try { localStorage.setItem(MINI_KEY, mini ? "0" : "1"); } catch {}
  };
  const needle = norm(q.trim());
  const shown = groups
    .map((g) => ({ ...g, items: needle ? g.items.filter((it) => norm(it.label).includes(needle) || norm(g.title ?? "").includes(needle)) : g.items }))
    .filter((g) => g.items.length);
  // فئة وحدة بس (مثل عامل الورشة)؟ ما نحتاج عناوين تنفتح وتنسد
  const flat = groups.length < 2;
  return (
    <>
      <button className="menu-btn" type="button" aria-label="القائمة" aria-expanded={open} onClick={() => setOpen(true)}>
        <Icon name="menu" />
      </button>
      <div className={`scrim ${open ? "on" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
      <aside className={`side ${open ? "open" : ""}`}>
        <div className="side-brand">{brand}</div>
        {all.length > 6 && (
          <label className="side-search">
            <Icon name="search" size={15} />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالأقسام" aria-label="ابحث بالأقسام" />
          </label>
        )}
        <nav className="side-nav" aria-label="الأقسام">
          {shown.map((g, i) => {
            const t = g.title ?? String(i);
            const here = g.items.some((it) => it.href === current);
            const isOpen = flat || mini || !!needle || here || !shut.has(t);
            return (
              <div key={t} className={`side-group ${here ? "here" : ""}`}>
                {!flat && g.title && (
                  <button type="button" className="side-title" aria-expanded={isOpen} onClick={() => toggle(t)} title={g.title}>
                    {g.icon && <Icon name={g.icon} size={16} />}
                    <span>{g.title}</span>
                    {!isOpen && <Badge b={sumBadges(g.items.map((it) => badges[it.href]))} />}
                    <svg className="chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                )}
                {isOpen && (
                  <div className="side-items">
                    {g.items.map((it) => (
                      <Link key={it.href} href={it.href} title={it.label} aria-current={it.href === current ? "page" : undefined}>
                        <Icon name={it.icon} size={17} />
                        <span>{it.label}</span>
                        <Badge b={badges[it.href]} />
                        <Pending />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {!shown.length && <p className="side-none">ماكو قسم بهذا الاسم</p>}
        </nav>
        <button type="button" className="side-mini-btn" onClick={flipMini} aria-pressed={mini} title={mini ? "توسيع القائمة" : "تصغير القائمة"}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d={mini ? "m14 6-6 6 6 6" : "m10 6 6 6-6 6"} /></svg>
          <span>{mini ? "توسيع القائمة" : "تصغير القائمة"}</span>
        </button>
        <div className="side-foot">{footer}</div>
      </aside>
    </>
  );
}

// الأرقام تبقى جنب القسم لحد ما الطلبات تخلص؛ تتحدث كل ما تنفتح صفحة، وكل دقيقة، ولما يرجع للنافذة
function useBadges(initial: NavBadges, path: string) {
  const [b, setB] = useState(initial);
  useEffect(() => setB(initial), [initial]);
  useEffect(() => {
    let dead = false;
    const load = () =>
      fetch("/api/nav-badges", { cache: "no-store" })
        .then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null))
        .then((d) => { if (d && !dead) setB(d); })
        .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    const onFocus = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onFocus);
    return () => { dead = true; clearInterval(t); document.removeEventListener("visibilitychange", onFocus); };
  }, [path]);
  return b;
}

const sumBadges = (list: (NavBadges[string] | undefined)[]) => {
  const xs = list.filter((x): x is NavBadges[string] => !!x);
  if (!xs.length) return undefined;
  return { n: xs.reduce((a, x) => a + x.n, 0), tone: xs.some((x) => x.tone === "bad") ? ("bad" as const) : ("warn" as const), title: xs.map((x) => x.title).join(" · ") };
};

function Badge({ b }: { b?: NavBadges[string] }) {
  if (!b || b.n <= 0) return null;
  return <span className={`nav-badge ${b.tone}`} title={b.title} aria-label={b.title}>{b.n > 99 ? "99+" : b.n}</span>;
}

// نقطة تدور جنب القسم اللي انضغط لحد ما تفتح صفحته، حتى يبين إن الضغطة وصلت
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="link-pending" aria-hidden="true" /> : null;
}

// عنوان الصفحة الحالية بالشريط العلوي، من نفس عناصر القائمة
export function PageTitle({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const all = groups.flatMap((g) => g.items);
  const hit = all.find((i) => i.href === bestHref(path, all));
  const cat = hit && groups.length > 1 ? groups.find((g) => g.items.includes(hit))?.title : undefined;
  const extra: Record<string, string> = { "/alerts": "التنبيهات" };
  // بصفحات التفاصيل (سجل واحد، جديد، تعديل، طباعة) نطلع زر رجوع للقائمة
  const parts = path.split("/").filter(Boolean);
  const deep = parts.length >= 2 && parts.slice(1).some((p) => /^[0-9a-f-]{20,}$/.test(p) || ["new", "edit", "print"].includes(p));
  const idIdx = parts.findIndex((p, i) => i > 0 && (/^[0-9a-f-]{20,}$/.test(p) || p === "new"));
  const last = parts[parts.length - 1];
  const parent = "/" + parts.slice(0, ["edit", "print"].includes(last) || idIdx < 1 ? parts.length - 1 : idIdx).join("/");
  return (
    <div className="crumb row" style={{ gap: 10, flexWrap: "nowrap" }}>
      {deep && (
        <Link href={parent} className="back" aria-label="رجوع" title="رجوع">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        </Link>
      )}
      {cat && cat !== hit?.label && <span className="crumb-cat">{cat}</span>}
      <span>{hit?.label ?? extra[path] ?? ""}</span>
    </div>
  );
}

// تبويبات داخل القسم (المبيعات، المشتريات...)
export function Nav({ items, badges = {} }: { items: { href: string; label: string }[]; badges?: NavBadges }) {
  const path = usePathname();
  // التبويب الفعال هو أطول رابط يطابق بداية المسار
  const hit = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(h + "/"));
  const best = items.filter((i) => hit(i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="tabs">
      {items.map((i) => {
        const active = i.href === best;
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined}>
            {i.label}
            <Badge b={badges[i.href]} />
          </Link>
        );
      })}
    </nav>
  );
}
