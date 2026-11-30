import { Letterhead } from "@/components/letterhead";
import type { Brand } from "@/lib/brand";
import { money } from "@/lib/labels";
import { dmy, fillLetter, type LetterCtx } from "@/lib/letters";

type Doc = Record<string, any>;

export const letterCtx = (d: Doc, brand: Brand): LetterCtx => ({
  ref_no: d.ref_no,
  date: d.doc_date,
  party: d.party,
  subject: d.subject,
  amount: d.amount != null ? money(d.amount, d.currency) : null,
  factory: brand.name,
  manager: d.signer || brand.manager_name,
});

// الفراغات الباقية تنلوّن حتى تبين قبل الطباعة
function Marked({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]\n]{1,60}\])/g);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i} className="blank">{p}</mark> : p))}</>;
}

// الكتاب الرسمي على ورقة المعمل
export function Letter({ d, brand }: { d: Doc; brand: Brand }) {
  const c = letterCtx(d, brand);
  const to = fillLetter(d.to_line, c);
  const cc = fillLetter(d.cc, c).split("\n").map((x) => x.trim()).filter(Boolean);
  return (
    <>
      <Letterhead brand={brand} title="كتاب" info={[["العدد", d.ref_no], ["التاريخ", dmy(d.doc_date)]]} />
      <div className="letter">
        {to && <p className="letter-to">{/^\s*(إلى|الى)/.test(to) ? "" : "إلى/ "}<Marked text={to} /></p>}
        {d.subject && <p className="letter-subject">م/ <Marked text={fillLetter(d.subject, c)} /></p>}
        <div className="letter-body"><Marked text={fillLetter(d.body, c)} /></div>
        <div className="letter-sign">
          <b>{d.signer || brand.manager_name || " "}</b>
          <div>{d.signer_title || "المدير المفوض"}</div>
        </div>
        {cc.length > 0 && (
          <div className="letter-cc">
            نسخة منه إلى:
            <ul>{cc.map((x) => <li key={x}><Marked text={x} /></li>)}</ul>
          </div>
        )}
      </div>
      {brand.footer && <div className="paper-foot">{brand.footer}</div>}
    </>
  );
}
