import Link from "next/link";
import { Input, Select, TextArea } from "@/components/ui";
import { MACHINE_STATUS } from "@/lib/labels";
import { saveMachine } from "./actions";

type Opt = { id: string; name: string };

export function MachineForm({
  m,
  workers,
  centers,
}: {
  m: Record<string, any> | null;
  workers: { id: string; full_name: string }[];
  centers: Opt[];
}) {
  return (
    <form action={saveMachine} className="panel">
      {m && <input type="hidden" name="id" value={m.id} />}
      <div className="fields">
        <Input name="code" label="الرقم" value={m?.code} required />
        <Input name="name" label="اسم الماكنة" value={m?.name} required />
        <Input name="brand" label="الشركة المصنعة" value={m?.brand} />
        <Input name="model" label="الموديل" value={m?.model} />
        <Input name="serial_no" label="الرقم التسلسلي" value={m?.serial_no} />
        <Input name="year_made" label="سنة الصنع" value={m?.year_made} type="number" />
        <Input name="supplier" label="الوكيل أو المورد" value={m?.supplier} />
        <Input name="capacity" label="القياس / القدرة" value={m?.capacity} />
        <Select
          name="status"
          label="الحالة"
          options={Object.fromEntries(Object.entries(MACHINE_STATUS).map(([k, v]) => [k, v.label]))}
          value={m?.status ?? "running"}
          blank={false}
        />
        <Select name="work_center_id" label="القسم / مركز العمل" options={Object.fromEntries(centers.map((c) => [c.id, c.name]))} value={m?.work_center_id} />
        <Select name="operator_id" label="المشغل" options={Object.fromEntries(workers.map((w) => [w.id, w.full_name]))} value={m?.operator_id} />
        <Input name="next_service" label="الصيانة القادمة" value={m?.next_service} type="date" />
        <Input name="hours_base" label="قراءة عداد الساعات يوم بدينا التسجيل" value={m?.hours_base ?? 0} type="number" />
        <Input name="hours_day" label="ساعات الشغل المعتادة باليوم" value={m?.hours_day ?? 8} type="number" />
        <Input name="hour_rate" label="كلفة ساعة التشغيل (كهرباء، غاز، استهلاك) د.ع" value={m?.hour_rate} type="number" />
        <TextArea name="notes" label="ملاحظات" value={m?.notes} />
      </div>

      <h3 className="sec">الهواء المضغوط</h3>
      <div className="fields">
        <label className="row full" style={{ fontSize: 14 }}>
          <input type="checkbox" name="needs_air" value="yes" defaultChecked={!!m?.needs_air} style={{ width: "auto" }} /> الماكنة تحتاج هواء مضغوط
        </label>
        <Input name="air_pressure_bar" label="ضغط الشغل (بار)" value={m?.air_pressure_bar} type="number" />
        <Input name="air_flow_lpm" label="الاستهلاك (لتر/دقيقة)" value={m?.air_flow_lpm} type="number" />
        <Input name="air_source" label="مصدر الهواء (الكمبريسة)" value={m?.air_source} />
        <Input name="air_notes" label="ملاحظات (فلتر، مجفف، نقاوة)" value={m?.air_notes} />
      </div>

      <h3 className="sec">الهيدروليك</h3>
      <div className="fields">
        <label className="row full" style={{ fontSize: 14 }}>
          <input type="checkbox" name="needs_hydraulic" value="yes" defaultChecked={!!m?.needs_hydraulic} style={{ width: "auto" }} /> الماكنة بيها هيدروليك
        </label>
        <Input name="hyd_pressure_bar" label="ضغط الشغل (بار)" value={m?.hyd_pressure_bar} type="number" />
        <Input name="hyd_oil_type" label="نوع الزيت (مثلاً ISO VG 46)" value={m?.hyd_oil_type} />
        <Input name="hyd_tank_l" label="سعة الخزان (لتر)" value={m?.hyd_tank_l} type="number" />
        <Input name="hyd_pump" label="المضخة / الموتور" value={m?.hyd_pump} />
        <Input name="hyd_notes" label="ملاحظات (فلاتر، تبريد)" value={m?.hyd_notes} />
      </div>
      <p className="meta">تبديل زيت الهيدروليك وفلاتر الهواء ضيفها كأجزاء بتبويب «الأجزاء والتبديل» حتى يطلعلك موعد تبديلها.</p>
      <div className="actions">
        <button className="btn" type="submit">حفظ</button>
        <Link className="btn ghost" href={m ? `/machines/${m.id}` : "/machines"}>إلغاء</Link>
      </div>
    </form>
  );
}
