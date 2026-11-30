import { Input, Select } from "@/components/ui";
import { DOC_KIND, labelsOf } from "@/lib/labels";
import { deleteTemplate, saveTemplate } from "./actions";

export const TEMPLATE_CATS = ["مخاطبات", "عروض وأسعار", "تأييد", "مالية", "مشاريع", "العاملين"];

export function TemplateForm({ t }: { t: Record<string, any> | null }) {
  return (
    <>
      <form action={saveTemplate} className="panel">
        {t && <input type="hidden" name="id" value={t.id} />}
        <datalist id="tpl-cats">{TEMPLATE_CATS.map((c) => <option key={c} value={c} />)}</datalist>
        <div className="fields">
          <Input name="name" label="اسم النموذج" value={t?.name} required />
          <Input name="category" label="المجموعة" value={t?.category ?? "مخاطبات"} list="tpl-cats" />
          <Select name="kind" label="نوع المستند" options={labelsOf(DOC_KIND)} value={t?.kind ?? "outgoing"} blank={false} />
          <Input name="sort" label="الترتيب" type="number" value={t?.sort ?? 100} />
          <Input name="subject" label="الموضوع" value={t?.subject} full />
          <Input name="to_line" label="إلى (الجهة)" value={t?.to_line} full />
          <label className="full">
            نص الكتاب
            <textarea name="body" defaultValue={t?.body ?? ""} rows={16} required className="letter-text" />
          </label>
          <label className="full">
            نسخة منه إلى (كل جهة بسطر)
            <textarea name="cc" defaultValue={t?.cc ?? ""} rows={3} />
          </label>
          {t && <Select name="active" label="الحالة" options={{ yes: "ظاهر بالنماذج", no: "مخفي" }} value={t.active ? "yes" : "no"} blank={false} />}
        </div>
        <p className="meta">
          اكتب الفراغات بين قوسين مربعين مثل <b>[اسم العامل]</b>. هذني تنملي وحدها: [الرقم]، [التاريخ]، [الجهة]، [الموضوع]، [المبلغ]، [اسم المعمل]، [المدير].
          الباقي يبين للمستخدم حتى يكمله قبل الطباعة.
        </p>
        <div className="actions"><button className="btn" type="submit">حفظ النموذج</button></div>
      </form>
      {t && (
        <form action={deleteTemplate} style={{ marginTop: 12 }}>
          <input type="hidden" name="id" value={t.id} />
          <button className="btn ghost sm" type="submit">{t.builtin ? "إخفاء النموذج" : "حذف النموذج"}</button>
        </form>
      )}
    </>
  );
}
