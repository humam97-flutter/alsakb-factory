// دليل الحسابات والقيود المزدوجة: أدوات مشتركة لصفحات الحسابات

export type GlAccount = { code: string; name: string; kind: string; parent: string | null; system: boolean; monetary: boolean; active: boolean };
export type TbRow = {
  account: string;
  currency: string;
  open_amt: number;
  open_iqd: number;
  debit: number;
  credit: number;
  debit_iqd: number;
  credit_iqd: number;
};

export const KIND: Record<string, string> = {
  asset: "موجودات",
  liability: "مطلوبات",
  equity: "حقوق ملكية",
  expense: "مصروفات",
  revenue: "إيرادات",
};

// من وين يجي كل قيد تلقائي، ووين يفتح
export const SRC: Record<string, { label: string; href?: (id: string) => string }> = {
  invoice: { label: "فاتورة بيع", href: (id) => `/sales/invoices/${id}` },
  credit: { label: "إشعار دائن" },
  receipt: { label: "قبض", href: () => "/sales/payments" },
  deduction: { label: "استقطاع زبون", href: () => "/accounts/deductions" },
  release: { label: "إطلاق تأمينات", href: () => "/accounts/deductions" },
  purchase: { label: "فاتورة شراء", href: (id) => `/purchases/invoices/${id}` },
  supplier_pay: { label: "تسديد مورد", href: () => "/purchases/payments" },
  payroll: { label: "استحقاق رواتب", href: () => "/payroll" },
  wage_pay: { label: "دفع راتب أو سلفة", href: () => "/payroll" },
  ss: { label: "الضمان الاجتماعي", href: () => "/payroll/social-security" },
  expense: { label: "مصروف", href: () => "/accounts/expenses" },
  custody: { label: "عهدة", href: (id) => `/accounts/custody/${id}` },
  custody_back: { label: "تسوية عهدة", href: (id) => `/accounts/custody/${id}` },
  cash: { label: "حركة صندوق", href: () => "/accounts/cash" },
  count: { label: "جرد صندوق", href: () => "/accounts/count" },
  partner: { label: "شركاء", href: () => "/accounts/partners" },
  build: { label: "بناء", href: () => "/construction" },
  asset: { label: "أصل", href: (id) => `/assets/${id}` },
  depreciation: { label: "اندثار", href: (id) => `/assets/${id}` },
  disposal: { label: "شطب أصل", href: (id) => `/assets/${id}` },
  stock: { label: "مخزن", href: () => "/stock" },
  journal: { label: "قيد يدوي", href: () => "/accounts/journal" },
};

// الحسابات اللي رصيدها الطبيعي مدين
export const debitNormal = (kind: string) => kind === "asset" || kind === "expense";

// يجمع ميزان المراجعة لكل حساب (بالدينار) ويضيف تسوية فرق الصرف لأرصدة الدولار النقدية
export function buildTrialBalance(rows: TbRow[], accounts: GlAccount[], rate: number) {
  const acc = new Map(accounts.map((a) => [a.code, a]));
  type Agg = { code: string; open: number; debit: number; credit: number; fx: number; usd: number; usdOpen: number };
  const by = new Map<string, Agg>();
  const get = (code: string) => {
    if (!by.has(code)) by.set(code, { code, open: 0, debit: 0, credit: 0, fx: 0, usd: 0, usdOpen: 0 });
    return by.get(code)!;
  };
  for (const r of rows) {
    const a = get(r.account);
    a.open += Number(r.open_iqd);
    a.debit += Number(r.debit_iqd);
    a.credit += Number(r.credit_iqd);
    if (r.currency === "USD") {
      a.usdOpen += Number(r.open_amt);
      a.usd += Number(r.open_amt) + Number(r.debit) - Number(r.credit);
      // فرق الصرف: الرصيد بالدولار بسعر نهاية الفترة ناقص قيمته المسجلة بالدينار
      if (acc.get(r.account)?.monetary) {
        const book = Number(r.open_iqd) + Number(r.debit_iqd) - Number(r.credit_iqd);
        a.fx += Math.round((Number(r.open_amt) + Number(r.debit) - Number(r.credit)) * rate - book);
      }
    }
  }
  const fxTotal = [...by.values()].reduce((s, a) => s + a.fx, 0);
  if (fxTotal) get("38").fx -= fxTotal;
  const list = [...by.values()]
    .map((a) => ({ ...a, account: acc.get(a.code), close: a.open + a.debit - a.credit + a.fx }))
    .sort((x, y) => x.code.localeCompare(y.code));
  return { list, fxTotal };
}

export type TbLine = ReturnType<typeof buildTrialBalance>["list"][number];

// مجموع الحسابات حسب الصنف الرئيسي (أول رقم)
export const classOf = (code: string) => code[0];
export const CLASS_NAME: Record<string, string> = { "1": "الموجودات", "2": "المطلوبات وحقوق الملكية", "3": "المصروفات", "4": "الإيرادات" };

export const fmtDr = (v: number) => (v > 0.004 ? v : 0);
export const fmtCr = (v: number) => (v < -0.004 ? -v : 0);

export function monthStart(day: string) {
  return day.slice(0, 7) + "-01";
}
export function yearStart(day: string) {
  return day.slice(0, 4) + "-01-01";
}

export const DEDUCTION_KIND: Record<string, string> = { tax: "ضريبة دخل مستقطعة", retention: "تأمينات محجوزة", other: "استقطاع آخر" };
