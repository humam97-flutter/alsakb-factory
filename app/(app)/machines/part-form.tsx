import { Input, Select, TextArea } from "@/components/ui";
import { PART_REASON, today } from "@/lib/labels";
import { addPartChange, savePart } from "./actions";

type Mat = { id: string; name: string; qty: number | string; unit: string };

// بيانات الجزء. التركيب الأول يتعدل من هنا بس قبل أول تبديل
export function PartForm({ p, machineId, materials, withInstall }: { p: Record<string, any> | null; machineId: string; materials: Mat[]; withInstall: boolean }) {
  return (
    <form action={savePart} className="panel">
      {p && <input type="hidden" name="id" value={p.id} />}
      <input type="hidden" name="machine_id" value={machineId} />
      <div className="fields">
        <Input name="name" label="اسم الجزء" value={p?.name} required />
        <Input name="part_no" label="رقم القطعة (Part No.)" value={p?.part_no} />
        <Input name="maker" label="الشركة المصنعة" value={p?.maker} />
        <Input name="qty" label="العدد بالماكنة" value={p?.qty ?? 1} type="number" />
        <Input name="life_hours" label="عمرها المتوقع بالساعات (اتركه فارغ ونحسبه من السجل)" value={p?.life_hours} type="number" />
        <Input name="life_days" label="أو عمرها بالأيام" value={p?.life_days} type="number" />
        <Select
          name="material_id"
          label="نفس القطعة بالمخزن (حتى تنصرف عند التبديل)"
          options={Object.fromEntries(materials.map((m) => [m.id, `${m.name} (موجود ${Number(m.qty)} ${m.unit})`]))}
          value={p?.material_id}
        />
        {withInstall && (
          <>
            <Input name="installed_on" label="تاريخ تركيب القطعة الحالية" value={p?.installed_on} type="date" />
            <Input name="installed_hours" label="عداد الماكنة يوم تركيبها" value={p?.installed_hours} type="number" />
          </>
        )}
        <TextArea name="spec" label="المواصفات والتفاصيل (القياس، المادة، الضغط، الفولتية...)" value={p?.spec} />
        <TextArea name="notes" label="ملاحظات" value={p?.notes} />
      </div>
      <div className="actions">
        <button className="btn" type="submit">{p ? "حفظ" : "+ إضافة الجزء"}</button>
      </div>
    </form>
  );
}

// تسجيل تبديل قطعة
export function ChangeForm({ partId, back, meter, canIssue }: { partId: string; back: string; meter: number; canIssue: boolean }) {
  return (
    <form action={addPartChange} className="panel">
      <input type="hidden" name="part_id" value={partId} />
      <input type="hidden" name="back" value={back} />
      <div className="fields">
        <Input name="day" label="تاريخ التبديل" type="date" value={today()} />
        <Input name="hours_at" label={`عداد الماكنة وقت التبديل (هسه ${Math.round(meter)})`} type="number" />
        <Select name="reason" label="السبب" options={Object.fromEntries(Object.entries(PART_REASON).map(([k, v]) => [k, v.label]))} value="wear" blank={false} />
        <Input name="done_by" label="بدّلها" />
        <Input name="cost" label="كلفة القطعة أو الشغل (د.ع)" type="number" />
        <Input name="downtime_hours" label="وقفت الماكنة كم ساعة" type="number" />
        <Input name="notes" label="ملاحظات" full />
        {canIssue && (
          <label className="row full" style={{ fontSize: 13 }}>
            <input type="checkbox" name="issue" value="yes" style={{ width: "auto" }} /> اصرف القطعة من المخزن (كلفتها تنحسب تلقائياً)
          </label>
        )}
      </div>
      <div className="actions"><button className="btn" type="submit">تسجيل التبديل</button></div>
    </form>
  );
}
