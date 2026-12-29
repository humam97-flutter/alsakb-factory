import Link from "next/link";
import { Input, Select } from "@/components/ui";
import { savePlan } from "../actions";

type Opt = { id: string; name: string };

export function PlanForm({
  p,
  machines,
  workers,
  vendors,
}: {
  p: Record<string, any> | null;
  machines: { id: string; code: string; name: string }[];
  workers: Opt[];
  vendors: Opt[];
}) {
  const opts = (l: Opt[]) => Object.fromEntries(l.map((x) => [x.id, x.name]));
  return (
    <form action={savePlan} className="panel">
      {p?.id && <input type="hidden" name="id" value={p.id} />}
      <div className="fields">
        <Select name="machine_id" label="الماكنة" options={Object.fromEntries(machines.map((m) => [m.id, `${m.code}. ${m.name}`]))} value={p?.machine_id} />
        <Input name="task" label="الشغلة: تبديل زيت الهيدروليك" value={p?.task} required />
        <Input name="every_days" label="كل كم يوم" value={p?.every_days} type="number" />
        <Input name="every_hours" label="أو كل كم ساعة شغل (من عداد الماكنة)" value={p?.every_hours} type="number" />
        <Input name="last_done" label="آخر مرة انعملت" value={p?.last_done} type="date" />
        <Input name="last_hours" label="العداد آخر مرة (فارغ = العداد هسه)" value={p?.last_hours} type="number" />
        <Input name="duration_hours" label="تاخذ كم ساعة تقريباً" value={p?.duration_hours} type="number" />
        <Select name="technician_id" label="الفني المسؤول" options={opts(workers)} value={p?.technician_id} />
        <Select name="vendor_id" label="أو شركة خارجية" options={opts(vendors)} value={p?.vendor_id} />
        <label className="full">
          قائمة الفحص: كل بند بسطر
          <textarea name="checklist" defaultValue={(p?.checklist ?? []).join("\n")} placeholder={"فحص مستوى الزيت\nتنظيف الفلتر\nفحص الأحزمة"} rows={5} />
        </label>
        <Input name="notes" label="ملاحظات" value={p?.notes} full />
      </div>
      <div className="actions">
        <button className="btn" type="submit">{p?.id ? "حفظ" : "+ إضافة الخطة"}</button>
        {p?.id && <Link className="btn ghost" href="/maintenance/plans">رجوع</Link>}
      </div>
    </form>
  );
}
