// الأقسام والصلاحيات. ملف بدون اعتماديات سيرفر حتى يقدر الـ middleware يستورده.
//
// كل مستخدم إله:
//  - مستوى وصول للبيانات (الدور: manager, production...) هذا اللي تفرضه قاعدة البيانات بالـ RLS من البداية
//  - وظيفة (job) تحدد أي أقسام يشوف، والمدير يقدر يضيف أو يشيل أقسام لكل موظف
//  - «مهامه فقط»: يشوف بس المراحل المسندة إله (مفروض بالـ RLS أيضاً)

export type Role = "manager" | "production" | "storekeeper" | "accountant" | "operator";

export const can = {
  finance: (r: Role) => r === "manager" || r === "accountant",
  production: (r: Role) => r === "manager" || r === "production",
  stock: (r: Role) => r === "manager" || r === "storekeeper",
  attendance: (r: Role) => r === "manager" || r === "production" || r === "accountant",
  stages: (r: Role) => r === "manager" || r === "production" || r === "operator",
  users: (r: Role) => r === "manager",
  docs: (r: Role) => r === "manager" || r === "accountant",
  requests: (r: Role) => r !== "operator",
};

const any = () => true;

export type Section = { key: string; label: string; href: string; icon: string; role: (r: Role) => boolean; hint?: string };
export type SectionGroup = { title?: string; icon?: string; items: Section[] };

// نفس ترتيب القائمة الجانبية: 7 فئات، والإدارة بالأخير. المفاتيح (key) ثابتة حتى ما تتأثر الصلاحيات المحفوظة
export const SECTIONS: SectionGroup[] = [
  {
    title: "الرئيسية",
    icon: "home",
    items: [
      { key: "dashboard", label: "اللوحة الرئيسية", href: "/", icon: "home", role: any },
      { key: "tasks", label: "مهامي", href: "/tasks", icon: "check", role: any, hint: "المراحل المسندة للموظف" },
      { key: "assistant", label: "المساعد الذكي", href: "/assistant", icon: "spark", role: any },
    ],
  },
  {
    title: "الإنتاج",
    icon: "factory",
    items: [
      { key: "orders", label: "أوامر العمل", href: "/orders", icon: "orders", role: any },
      { key: "production", label: "الإنتاج والتخطيط", href: "/production", icon: "factory", role: any },
      { key: "floor", label: "شاشة الورشة", href: "/floor", icon: "clock", role: can.stages },
      { key: "cutting", label: "القص والألواح", href: "/cutting", icon: "cut", role: any },
      { key: "quality", label: "الجودة واللحام", href: "/quality", icon: "check", role: any },
    ],
  },
  {
    title: "الهندسة",
    icon: "calc",
    items: [
      { key: "engineering", label: "الحاسبات الهندسية", href: "/tools/engineering", icon: "calc", role: any },
      { key: "weight", label: "حاسبة الوزن", href: "/tools/weight", icon: "scale", role: any },
    ],
  },
  {
    title: "المكائن والصيانة",
    icon: "machine",
    items: [
      { key: "machines", label: "المكائن", href: "/machines", icon: "machine", role: any },
      { key: "maintenance", label: "الصيانة", href: "/maintenance", icon: "wrench", role: any },
      { key: "assets", label: "الأصول", href: "/assets", icon: "asset", role: can.finance },
    ],
  },
  {
    title: "المخزن والمشتريات",
    icon: "stock",
    items: [
      { key: "stock", label: "المخزن", href: "/stock", icon: "stock", role: any },
      { key: "purchases", label: "المشتريات", href: "/purchases", icon: "cart", role: can.requests },
      { key: "deliveries", label: "وصولات التسليم", href: "/deliveries", icon: "docs", role: can.requests },
    ],
  },
  {
    title: "المبيعات والمشاريع",
    icon: "sales",
    items: [
      { key: "sales", label: "المبيعات", href: "/sales", icon: "sales", role: can.finance },
      { key: "projects", label: "المشاريع والمناقصات", href: "/projects", icon: "briefcase", role: can.finance },
      { key: "construction", label: "حسابات البناء", href: "/construction", icon: "build", role: can.finance },
    ],
  },
  {
    title: "المالية والعمال",
    icon: "wallet",
    items: [
      { key: "accounts", label: "الحسابات", href: "/accounts", icon: "wallet", role: can.finance },
      { key: "payroll", label: "الرواتب", href: "/payroll", icon: "money", role: can.finance },
      { key: "workers", label: "العمال", href: "/workers", icon: "workers", role: can.attendance },
    ],
  },
  {
    title: "الإدارة",
    icon: "settings",
    items: [
      { key: "documents", label: "المستندات", href: "/documents", icon: "docs", role: can.docs },
      { key: "import", label: "استيراد من Excel", href: "/import", icon: "import", role: (r) => can.finance(r) || can.stock(r) || can.production(r) },
      { key: "users", label: "المستخدمون والصلاحيات", href: "/users", icon: "users", role: can.users },
      { key: "audit", label: "سجل التعديلات", href: "/audit", icon: "history", role: can.users },
      { key: "settings", label: "الإعدادات", href: "/settings", icon: "settings", role: can.users },
    ],
  },
];

export const ALL_SECTIONS = SECTIONS.flatMap((g) => g.items);
export const ALL_KEYS = ALL_SECTIONS.map((s) => s.key);

// المستوى اللي يحدد شنو تسمح قاعدة البيانات
export const ROLE_INFO: Record<Role, string> = {
  manager: "كل شي، ويدير المستخدمين",
  production: "أوامر العمل والإنتاج والعمال، بدون أسعار وأجور",
  storekeeper: "المخزن وحركاته وطلبات المواد",
  accountant: "المال: المبيعات والمشتريات والحسابات والرواتب والمستندات",
  operator: "يحدّث مراحل الشغل ويبلّغ عن الأعطال",
};

// الـ middleware يمرر نتيجة my_access للصفحات بهذا الرأس حتى ما تنطلب مرتين
export const ME_HEADER = "x-alsakb-me";

// شنو يرجع من دالة my_access بقاعدة البيانات
export type AccessRow = {
  id?: string; // id والاسم والهاتف من ملف 0029
  full_name?: string;
  phone?: string;
  role: Role;
  job_id: string | null;
  job_name: string | null;
  job_perms: string[] | null; // null = بدون وظيفة، ياخذ كل أقسام دوره
  perms_add: string[] | null;
  perms_remove: string[] | null;
  own_only: boolean;
  worker_id: string | null;
};

export type Access = { role: Role; keys: Set<string>; ownOnly: boolean; workerId: string | null; jobName: string | null };

// الأقسام الفعلية = (أقسام الوظيفة + المضافة) - المحذوفة، وبعدها لازم الدور يسمح بيها
export function effectiveKeys(role: Role, jobPerms: string[] | null, add: string[] = [], remove: string[] = []) {
  if (role === "manager") return new Set(ALL_KEYS);
  const base = jobPerms ?? ALL_KEYS;
  const keys = new Set([...base, ...add].filter((k) => !remove.includes(k)));
  for (const s of ALL_SECTIONS) if (!s.role(role)) keys.delete(s.key);
  return keys;
}

export function toAccess(a: AccessRow): Access {
  const keys = effectiveKeys(a.role, a.job_perms, a.perms_add ?? [], a.perms_remove ?? []);
  const ownOnly = a.role !== "manager" && !!a.own_only;
  // اللي مهامه فقط ما يشوف غير مهامه وأدوات ما بيها بيانات
  if (ownOnly) for (const k of [...keys]) if (!["tasks", "weight", "engineering", "floor", "assistant"].includes(k)) keys.delete(k);
  return { role: a.role, keys, ownOnly, workerId: a.worker_id, jobName: a.job_name };
}

// صلاحيات احتياطية إذا ملف 0028 بعده ما انشغل: نفس السلوك القديم
export function legacyAccess(role: Role): Access {
  return { role, keys: effectiveKeys(role, null), ownOnly: false, workerId: null, jobName: null };
}

// القسم اللي يتبعه المسار (أطول بداية مطابقة)، أو null للصفحات العامة مثل التنبيهات
export function sectionFor(path: string): Section | null {
  let best: Section | null = null;
  for (const s of ALL_SECTIONS) {
    const hit = s.href === "/" ? path === "/" : path === s.href || path.startsWith(s.href + "/");
    if (hit && (!best || s.href.length > best.href.length)) best = s;
  }
  return best;
}

// أول صفحة مسموحة، للتحويل إذا فتح صفحة ممنوعة
export function homeFor(a: Access) {
  if (a.ownOnly && a.keys.has("tasks")) return "/tasks";
  return ALL_SECTIONS.find((s) => a.keys.has(s.key))?.href ?? "/tasks";
}
