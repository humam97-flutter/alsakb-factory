import { Input, Select, TextArea } from "@/components/ui";
import { CURRENCIES, PURCHASE_KIND, today } from "@/lib/labels";
import { savePurchase } from "../actions";

export function PurchaseHeadForm({
  r,
  suppliers,
  orders = [],
  supplierId,
  kind,
  orderId,
}: {
  r: Record<string, any> | null;
  suppliers: { id: string; name: string }[];
  orders?: { id: string; no: number; product: string }[];
  supplierId?: string;
  kind?: string;
  orderId?: string;
}) {
  const k = r?.kind ?? (kind && PURCHASE_KIND[kind] ? kind : "materials");
  return (
    <form action={savePurchase} className="panel">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="fields">
        <fieldset className="kinds full">
          <legend>نوع المشتريات</legend>
          {Object.entries(PURCHASE_KIND).map(([v, o]) => (
            <label key={v}>
              <input type="radio" name="kind" value={v} defaultChecked={k === v} />
              <span><b>{o.label}</b><small>{o.hint}</small></span>
            </label>
          ))}
        </fieldset>
        <Select
          name="order_id"
          label="أمر العمل (للشراء المباشر بس)"
          options={Object.fromEntries(orders.map((o) => [o.id, `#${o.no} · ${o.product}`]))}
          value={r?.order_id ?? orderId}
          full
        />
        <Select name="supplier_id" label="المورد" options={Object.fromEntries(suppliers.map((s) => [s.id, s.name]))} value={r?.supplier_id ?? supplierId} />
        {!r && (
          <>
            <Input name="new_supplier" label="أو مورد جديد: الاسم" />
            <Input name="new_phone" label="هاتف المورد الجديد" type="tel" />
          </>
        )}
        <Input name="supplier_ref" label="رقم فاتورة المورد" value={r?.supplier_ref} />
        <Input name="day" label="التاريخ" type="date" value={r?.day ?? today()} />
        <Input name="due_date" label="موعد التسديد" type="date" value={r?.due_date} />
        <Select name="currency" label="العملة" options={CURRENCIES} value={r?.currency ?? "IQD"} blank={false} />
        <Input name="discount" label="خصم (مبلغ)" type="number" value={r?.discount ?? 0} />
        <TextArea name="notes" label="ملاحظات" value={r?.notes} />
      </div>
      <div className="actions"><button className="btn" type="submit">{r ? "حفظ" : "التالي: البنود"}</button></div>
    </form>
  );
}
