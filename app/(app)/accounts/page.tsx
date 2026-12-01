import Link from "next/link";
import { money } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";

type Card = { href: string; title: string; hint: string; tone?: string; value?: string };

// الحسابات: صفحة وحدة تجمع كل الشاشات بمجاميع، بدل تبويبات كثيرة
export default async function AccountsHome() {
  const db = await supabase();
  const [{ data: cash }, { data: cust }, { data: supp }, { data: bank }, { data: custody }, { data: st }] = await Promise.all([
    db.from("account_balances").select("currency, balance, active"),
    db.from("customer_balances").select("currency, balance"),
    db.from("supplier_balances").select("currency, balance"),
    db.from("bank_lines").select("id").is("matched_source", null).limit(1000),
    db.from("custody").select("id").eq("status", "open"),
    db.from("settings").select("locked_until").eq("id", 1).maybeSingle(),
  ]);
  const sum = (rows: { currency: string; balance: number }[] | null, cur: string, pos = true) =>
    (rows ?? []).filter((r) => r.currency === cur && (pos ? Number(r.balance) > 0 : true)).reduce((s, r) => s + Number(r.balance), 0);
  const both = (rows: { currency: string; balance: number }[] | null, pos = true) => {
    const usd = sum(rows, "USD", pos);
    return money(sum(rows, "IQD", pos)) + (usd ? ` + ${money(usd, "USD")}` : "");
  };
  const openBank = (bank ?? []).length;

  const groups: { title: string; cards: Card[] }[] = [
    {
      title: "الشغل اليومي",
      cards: [
        { href: "/accounts/cash", title: "الصندوق", hint: "كل فلس داخل وطالع", value: both(cash as never, false) },
        { href: "/accounts/expenses", title: "المصاريف", hint: "إيجار، كهرباء، وقود، وسقف كل نوع" },
        { href: "/accounts/banks", title: "الصناديق والمصارف", hint: "الحسابات والتحويل بينها" },
        { href: "/accounts/reconcile", title: "مطابقة كشف المصرف", hint: "ارفع كشف المصرف واشوف الفروقات", value: openBank ? `${openBank} سطر ما متطابق` : undefined, tone: openBank ? "warn" : undefined },
        { href: "/accounts/cheques", title: "الصكوك", hint: "الواردة والصادرة ومواعيدها" },
        { href: "/accounts/custody", title: "العهد", hint: "فلوس بيد الناس لحد التسوية", value: custody?.length ? `${custody.length} مفتوحة` : undefined },
        { href: "/accounts/count", title: "جرد الصندوق", hint: "النقد الموجود مقابل المفروض" },
      ],
    },
    {
      title: "الزباين والموردين",
      cards: [
        { href: "/accounts/aging", title: "أعمار الديون", hint: "منو متأخر وشكد", value: `لنا: ${both(cust as never)}` },
        { href: "/purchases/payments", title: "ديون الموردين", hint: "التسديد ومواعيده", value: `علينا: ${both(supp as never)}` },
        { href: "/accounts/deductions", title: "الاستقطاعات والتأمينات", hint: "ضريبة الدوائر والتأمينات المحجوزة" },
        { href: "/accounts/profit", title: "ربح كل زبون", hint: "الإيراد ناقص كلفة أوامره" },
      ],
    },
    {
      title: "التقارير",
      cards: [
        { href: "/accounts/report", title: "التقرير الشهري", hint: "المبيعات والكلف لكل شهر ويا الرسم" },
        { href: "/accounts/ledger", title: "ميزان المراجعة", hint: "كل الحسابات مدين ودائن" },
        { href: "/accounts/ledger?view=is", title: "قائمة الدخل", hint: "الربح والخسارة لأي فترة" },
        { href: "/accounts/ledger?view=bs", title: "المركز المالي", hint: "الموجودات والمطلوبات وحق الشركاء" },
        { href: "/accounts/jobs", title: "كلفة الأوامر", hint: "المقدّر مقابل الفعلي لكل أمر" },
        { href: "/accounts/forecast", title: "التدفق النقدي", hint: "الصندوق خلال 8 أسابيع جاية" },
      ],
    },
    {
      title: "القيود والإعدادات",
      cards: [
        { href: "/accounts/journal", title: "دفتر اليومية", hint: "كل القيود بالتاريخ" },
        { href: "/accounts/journal/new", title: "قيد يدوي", hint: "للتسويات بس" },
        { href: "/accounts/chart", title: "دليل الحسابات", hint: "الحسابات والفرعية" },
        { href: "/accounts/fx", title: "سعر الدولار", hint: "السعر اليومي وفرق الصرف" },
        { href: "/accounts/partners", title: "الشركاء ورأس المال", hint: "رأس المال والسحوبات" },
        { href: "/accounts/close", title: "قفل الشهر", hint: "يمنع التعديل على الأشهر القديمة", value: st?.locked_until ? `مقفول لحد ${st.locked_until}` : "ماكو قفل" },
      ],
    },
  ];

  return (
    <>
      <div className="bar"><h2>الحسابات</h2></div>
      {groups.map((g) => (
        <section key={g.title}>
          <h3 className="sec">{g.title}</h3>
          <div className="grid">
            {g.cards.map((c) => (
              <Link key={c.href} href={c.href} className="card" style={c.tone ? ({ "--s": `var(--${c.tone})` } as React.CSSProperties) : undefined}>
                <span className="t">{c.title}</span>
                <span className="meta">{c.hint}</span>
                {c.value && <b className="num" style={{ fontSize: 14 }}>{c.value}</b>}
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
