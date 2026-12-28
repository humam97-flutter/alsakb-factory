import Link from "next/link";
import { Input, Select, TextArea } from "@/components/ui";
import { MAINT_KIND, labelsOf, today } from "@/lib/labels";
import { MAINT_PRIORITY, MAINT_STAGE } from "@/lib/maintenance";
import { saveMaintenance } from "./actions";

type Opt = { id: string; name: string };

// وقت بصيغة حقل datetime-local بتوقيت بغداد
const local = (v: string | null | undefined) =>
  v ? new Date(new Date(v).getTime() + 3 * 3600000).toISOString().slice(0, 16) : null;

export function MaintForm({
  r,
  machines,
  workers,
  vendors,
  canEdit,
}: {
  r: Record<string, any> | null;
  machines: { id: string; code: string; name: string }[];
  workers: Opt[];
  vendors: Opt[];
  canEdit: boolean;
}) {
  const opts = (l: Opt[]) => Object.fromEntries(l.map((x) => [x.id, x.name]));
  return (
    <form action={saveMaintenance} className="panel">
      {r?.id && <input type="hidden" name="id" value={r.id} />}
      <div className="fields">
        <Select name="machine_id" label="الماكنة" options={Object.fromEntries(machines.map((m) => [m.id, `${m.code}. ${m.name}`]))} value={r?.machine_id} full />
        <Select name="kind" label="النوع" options={labelsOf(MAINT_KIND)} value={r?.kind ?? "breakdown"} blank={false} />
        <Select name="priority" label="الأولوية" options={labelsOf(MAINT_PRIORITY)} value={r?.priority ?? "normal"} blank={false} />
        {canEdit ? (
          <Select name="stage" label="المرحلة" options={labelsOf(MAINT_STAGE)} value={r?.stage ?? "reported"} blank={false} />
        ) : (
          <input type="hidden" name="stage" value="reported" />
        )}
        <Input name="day" label="التاريخ" value={r?.day ?? today()} type="date" />
        <Input name="reported_by" label="منو بلّغ" value={r?.reported_by} />
        <TextArea name="description" label="الوصف: شنو العطل أو شنو المطلوب" value={r?.description} />
        {canEdit && (
          <>
            <Select name="technician_id" label="الفني المسؤول" options={opts(workers)} value={r?.technician_id} />
            <Input name="labor_hours" label="ساعات شغل الفني" value={r?.labor_hours} type="number" />
            <Input name="done_by" label="نفذها (إذا مو من العمال)" value={r?.done_by} />
            <Select name="vendor_id" label="شركة صيانة خارجية" options={opts(vendors)} value={r?.vendor_id} />
            <Input name="vendor_cost" label="فاتورة الشركة (د.ع)" value={r?.vendor_cost} type="number" />
            <Input name="vendor_invoice" label="رقم فاتورة الشركة" value={r?.vendor_invoice} />
            <Input name="cost" label="كلفة ثانية (أجور، مصاريف) د.ع" value={r?.cost} type="number" />
            <Input name="downtime_hours" label="وقفت الماكنة كم ساعة" value={r?.downtime_hours} type="number" />
            <Input name="started_at" label="بداية التصليح" value={local(r?.started_at)} type="datetime-local" />
            <Input name="finished_at" label="نهاية التصليح" value={local(r?.finished_at)} type="datetime-local" />
            <TextArea name="cause" label="سبب العطل" value={r?.cause} />
            <TextArea name="fix" label="شنو انعمل (الحل)" value={r?.fix} />
          </>
        )}
      </div>
      <div className="actions">
        <button className="btn" type="submit">حفظ</button>
        <Link className="btn ghost" href="/maintenance">إلغاء</Link>
      </div>
    </form>
  );
}
