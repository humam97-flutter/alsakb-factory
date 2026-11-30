// نماذج الكتب: الفراغات تنكتب بين قوسين مربعين مثل [الجهة]، والمعروفة منها تنملي وحدها

export type LetterCtx = {
  ref_no?: string | null;
  date?: string | null;
  party?: string | null;
  subject?: string | null;
  amount?: string | null;
  factory?: string | null;
  manager?: string | null;
};

// تاريخ بالشكل العراقي: 30/11/2026
export const dmy = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "");

export function fillLetter(text: string | null | undefined, c: LetterCtx) {
  if (!text) return "";
  const map: Record<string, string | null | undefined> = {
    "الرقم": c.ref_no,
    "التاريخ": dmy(c.date),
    "الجهة": c.party,
    "الموضوع": c.subject,
    "المبلغ": c.amount,
    "اسم المعمل": c.factory,
    "المدير": c.manager,
  };
  return text.replace(/\[([^\]\n]{1,60})\]/g, (all, k: string) => {
    const v = map[k.trim()];
    return v ? v : all;
  });
}

// الفراغات اللي بعدها ما انملت
export function blanks(...texts: (string | null | undefined)[]) {
  const out = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(/\[([^\]\n]{1,60})\]/g)) out.add(m[1].trim());
  return [...out];
}
