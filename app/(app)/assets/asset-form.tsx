import { Input, Select, TextArea } from "@/components/ui";
import { ASSET_CATEGORY, CURRENCIES, today } from "@/lib/labels";
import type { Store } from "@/lib/stores";
import { saveAsset } from "./actions";

// العمر الإنتاجي المقترح لكل صنف (سنوات)
export const LIFE: Record<string, number> = { machines: 10, equipment: 7, tools: 3, vehicles: 8, furniture: 5, computers: 3, buildings: 25, other: 5 };

export function AssetForm({ a, suppliers, machines, stores = [] }: { a: Record<string, any> | null; suppliers: { id: string; name: string }[]; machines: { id: string; code: string; name: string }[]; stores?: Store[] }) {
  const toolsStore = stores.find((s) => s.kind === "tools")?.id;
  return (
    <form action={saveAsset} className="panel">
      {a && <input type="hidden" name="id" value={a.id} />}
      {a && <input type="hidden" name="status" value={a.status} />}
      <div className="fields">
        <Input name="name" label="اسم الأصل" value={a?.name} full required />
        <Select name="category" label="الصنف" options={ASSET_CATEGORY} value={a?.category ?? "equipment"} blank={false} />
        <Input name="purchase_day" label="تاريخ الشراء" type="date" value={a?.purchase_day ?? today()} />
        <Input name="cost" label="كلفة الشراء" type="number" value={a?.cost} required />
        <Select name="currency" label="العملة" options={CURRENCIES} value={a?.currency ?? "IQD"} blank={false} />
        <Input name="life_years" label="العمر الإنتاجي (سنة)" type="number" value={a?.life_years ?? 5} />
        <Input name="salvage" label="قيمته بنهاية العمر (خردة)" type="number" value={a?.salvage ?? 0} />
        <Select name="supplier_id" label="المورد" options={Object.fromEntries(suppliers.map((s) => [s.id, s.name]))} value={a?.supplier_id} />
        <Select name="machine_id" label="مربوط بماكنة (اختياري)" options={Object.fromEntries(machines.map((m) => [m.id, `${m.code}. ${m.name}`]))} value={a?.machine_id} />
        <Input name="serial_no" label="الرقم التسلسلي / رقم اللوحة" value={a?.serial_no} />
        {stores.length > 0 && (
          <Select name="store_id" label="المخزن (للعدد والمعدات المنقولة)" options={Object.fromEntries(stores.map((s) => [s.id, s.name]))} value={a ? a.store_id : toolsStore} />
        )}
        <Input name="location" label="المكان" value={a?.location} />
        <Input name="custodian" label="المسؤول عنه (العهدة)" value={a?.custodian} />
        <TextArea name="notes" label="ملاحظات" value={a?.notes} />
      </div>
      <p className="meta">
        الاندثار بالقسط الثابت: (الكلفة − قيمة نهاية العمر) ÷ عدد الأشهر، وينحسب كلفة كل شهر بالتقرير الشهري بدل ما تنحسب الكلفة كلها بشهر الشراء.
        العمر المقترح: مكائن 10، معدات 7، عدد 3، سيارات 8، أثاث 5، حاسبات 3، مباني 25 سنة.
      </p>
      <div className="actions"><button className="btn" type="submit">حفظ</button></div>
    </form>
  );
}
