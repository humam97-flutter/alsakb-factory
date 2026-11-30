import { Input, Select, TextArea } from "@/components/ui";
import { BUILD_STATUS, CURRENCIES, today } from "@/lib/labels";
import { saveProject } from "./actions";

export function ProjectForm({ p }: { p: Record<string, any> | null }) {
  return (
    <form action={saveProject} className="panel">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="fields">
        <Input name="name" label="اسم مشروع البناء" value={p?.name} full required />
        <Input name="location" label="المكان" value={p?.location} />
        <Input name="contractor" label="المقاول (إذا اكو)" value={p?.contractor} />
        <Input name="budget" label="الميزانية التقديرية" type="number" value={p?.budget} />
        <Select name="currency" label="العملة" options={CURRENCIES} value={p?.currency ?? "IQD"} blank={false} />
        <Input name="start_day" label="تاريخ البداية" type="date" value={p?.start_day ?? today()} />
        <Input name="end_day" label="تاريخ الانتهاء" type="date" value={p?.end_day} />
        <Select name="status" label="الحالة" options={Object.fromEntries(Object.entries(BUILD_STATUS).map(([k, v]) => [k, v.label]))} value={p?.status ?? "active"} blank={false} />
        <TextArea name="notes" label="ملاحظات" value={p?.notes} />
      </div>
      <div className="actions"><button className="btn" type="submit">حفظ</button></div>
    </form>
  );
}
