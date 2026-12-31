import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, type IdPageProps } from "@/components/ui";
import { can, requireRole } from "@/lib/auth";
import { ASSET_CATEGORY, ASSET_LIFE, MATERIAL_KINDS, money, num, PAY_METHOD, PURCHASE_KIND, STOCK_PURCHASE, UNITS } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { addPurchaseLine, deletePurchase, deletePurchaseLine, deleteSupplierPayment, receivePurchase } from "../../actions";
import { assetFromLine } from "../../../assets/actions";
import { SupplierPayForm } from "../../supplier-pay-form";
import { PurchaseHeadForm } from "../head-form";

export default async function PurchaseInvoicePage({ params, searchParams }: IdPageProps) {
  await requireRole(can.finance);
  const { id } = await params;
  const { error, ok, edit } = await searchParams;
  const db = await supabase();
  const [{ data: inv }, { data: lines }, { data: tot }, { data: payments }, { data: suppliers }, { data: materials }, { data: orders }, { data: stores }] = await Promise.all([
    db.from("purchase_invoices").select("*, supplier:suppliers(id, name), order:work_orders(id, no, product)").eq("id", id).maybeSingle(),
    db.from("purchase_lines").select("*, material:materials(name, currency)").eq("invoice_id", id).order("position"),
    db.from("purchase_totals").select("*").eq("invoice_id", id).maybeSingle(),
    db.from("supplier_payments").select("*").eq("invoice_id", id).order("day"),
    db.from("suppliers").select("id, name").order("name"),
    db.from("materials").select("id, name, spec, unit, unit_price, currency").order("name"),
    db.from("work_orders").select("id, no, product").not("status", "in", "(delivered,cancelled)").order("no", { ascending: false }).limit(200),
    db.from("stores").select("id, name, is_default").order("name"),
  ]);
  if (!inv) notFound();
  const s = inv.supplier as { id: string; name: string };
  const total = Number(tot?.total ?? 0);
  const balance = Number(tot?.balance ?? 0);
  const back = `/purchases/invoices/${id}`;
  const stockLines = (lines ?? []).filter((l) => l.material_id);
  const kind: string = inv.kind ?? "materials";
  const isStock = STOCK_PURCHASE.includes(kind);
  const order = inv.order as { id: string; no: number; product: string } | null;
  const orderList = [...(orders ?? []), ...(order && !(orders ?? []).some((o) => o.id === order.id) ? [order] : [])];

  return (
    <>
      <Alert error={error} ok={ok} />
      <div className="bar">
        <h2>فاتورة شراء #{inv.no} · <Link href={`/purchases/suppliers/${s.id}`}>{s.name}</Link></h2>
        {PURCHASE_KIND[kind] && <span className={`pill tone-${PURCHASE_KIND[kind].tone}`}>{PURCHASE_KIND[kind].label}</span>}
        {order && <Link className="btn ghost sm" href={`/orders/${order.id}`}>أمر #{order.no} · {order.product}</Link>}
        {inv.supplier_ref && <span className="meta">رقم المورد: {inv.supplier_ref}</span>}
        <Link className="btn ghost" href={edit ? back : `${back}?edit=1`}>{edit ? "إخفاء التعديل" : "تعديل الرأس"}</Link>
      </div>
      {edit && <PurchaseHeadForm r={inv} suppliers={suppliers ?? []} orders={orderList} />}
      {PURCHASE_KIND[kind] && <p className="meta" style={{ marginTop: -4 }}>{PURCHASE_KIND[kind].hint}.</p>}

      <div className="kpis" style={{ marginBottom: 12 }}>
        <div className="kpi"><b>{money(total, inv.currency)}</b><span>الإجمالي</span></div>
        <div className="kpi"><b className="tone-ok">{money(tot?.paid, inv.currency)}</b><span>سددنا</span></div>
        <div className="kpi"><b className={balance > 0 ? "tone-bad" : ""}>{money(balance, inv.currency)}</b><span>الباقي علينا</span></div>
      </div>

      <div className="tbl">
        <table>
          <thead><tr><th>#</th><th>البند</th><th>المخزن</th><th className="n">الكمية</th><th className="n">السعر</th><th className="n">المبلغ</th><th></th></tr></thead>
          <tbody>
            {(lines ?? []).map((l, i) => (
              <tr key={l.id}>
                <td className="num">{i + 1}</td>
                <td style={{ whiteSpace: "normal", minWidth: 180 }}>{l.description}</td>
                <td>
                  {l.material_id ? (
                    <span className="pill tone-info">مادة</span>
                  ) : l.asset_id ? (
                    <Link className="pill tone-ok" href={`/assets/${l.asset_id}`}>أصل</Link>
                  ) : (
                    <form action={assetFromLine} className="row" style={{ gap: 6 }}>
                      <input type="hidden" name="line_id" value={l.id} />
                      <span className="meta">مصروف</span>
                      <button className="btn ghost sm" type="submit" title="إذا هذا البند ماكنة أو معدات أو أي شي يبقى سنين">← أصل</button>
                    </form>
                  )}
                </td>
                <td className="n num">{num(l.qty)} {l.unit}</td>
                <td className="n num">{money(l.unit_price, inv.currency)}</td>
                <td className="n num">{money(Number(l.qty) * Number(l.unit_price), inv.currency)}</td>
                <td>
                  {!(inv.received_at && l.material_id) && (
                    <form action={deletePurchaseLine}>
                      <input type="hidden" name="invoice_id" value={inv.id} />
                      <input type="hidden" name="id" value={l.id} />
                      <button className="btn ghost sm" type="submit" aria-label={`حذف ${l.description}`}>×</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {!lines?.length && <tr><td colSpan={7} className="meta">ضيف البنود من تحت.</td></tr>}
          </tbody>
          <tfoot>
            {Number(inv.discount) > 0 && (
              <tr><td colSpan={5}>الخصم</td><td className="n num">{money(-Number(inv.discount), inv.currency)}</td><td /></tr>
            )}
            <tr><td colSpan={5}><b>الإجمالي</b></td><td className="n num"><b>{money(total, inv.currency)}</b></td><td /></tr>
          </tfoot>
        </table>
      </div>

      <form action={addPurchaseLine} className="panel" style={{ marginTop: 10 }}>
        <input type="hidden" name="invoice_id" value={inv.id} />
        <div className="fields">
          {isStock && (
            <label className="full">
              مادة من المخزن (تدخل المخزن ويتحدث سعرها)
              <select name="material_id" defaultValue="">
                <option value="">— بند مو مادة مخزن (نقل، تحميل...) —</option>
                {(materials ?? []).map((m) => (
                  <option key={m.id} value={m.id}>{m.name}{m.spec ? ` · ${m.spec}` : ""} ({m.unit}، آخر سعر {money(m.unit_price, m.currency)})</option>
                ))}
              </select>
            </label>
          )}
          {isStock && (
            <details className="full">
              <summary style={{ cursor: "pointer" }}>+ مادة جديدة مو موجودة بالمخزن؟ عرّفها من هنا</summary>
              <div className="fields" style={{ marginTop: 8 }}>
                <label className="full">اسم المادة الجديدة<input name="new_name" placeholder="مثلاً: لوح حديد أسود" /></label>
                <label>
                  النوع
                  <select name="new_kind" defaultValue="">
                    <option value="">—</option>
                    {MATERIAL_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </label>
                <label>الرتبة (مثل ST37)<input name="new_grade" /></label>
                <label>السمك / القياس<input name="new_spec" placeholder="مثلاً: 6 ملم 1500×6000" /></label>
                <label>
                  الوحدة
                  <select name="new_unit" defaultValue="قطعة">
                    {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </label>
                {(stores?.length ?? 0) > 1 && (
                  <label>
                    المخزن
                    <select name="new_store_id" defaultValue={stores?.find((x) => x.is_default)?.id ?? stores?.[0]?.id}>
                      {stores!.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <p className="meta">إذا كتبت اسم مادة جديدة، تنضاف للمخزن تلقائياً بسعر هذا البند، وتدخل المخزن ويا باقي المواد عند الاستلام.</p>
            </details>
          )}
          {kind === "assets" && (
            <>
              <label>
                صنف الأصل
                <select name="category" defaultValue="equipment">
                  {Object.entries(ASSET_CATEGORY).map(([k, v]) => <option key={k} value={k}>{v} ({ASSET_LIFE[k]} سنة)</option>)}
                </select>
              </label>
              <label>العمر الإنتاجي (سنة)<input name="life_years" type="number" step="any" placeholder="حسب الصنف" /></label>
            </>
          )}
          <label className="full">{isStock ? "الوصف (اختياري للمادة)" : kind === "assets" ? "اسم الأصل (مثلاً: ماكنة لحام Lincoln 400A)" : "الوصف"}<input name="description" required={!isStock} /></label>
          <label>الكمية<input name="qty" type="number" step="any" inputMode="decimal" required /></label>
          <label>سعر الوحدة ({inv.currency === "USD" ? "دولار" : "دينار"})<input name="unit_price" type="number" step="any" inputMode="decimal" required /></label>
        </div>
        <div className="actions"><button className="btn" type="submit">+ إضافة البند</button></div>
      </form>

      {(isStock || inv.received_at) && <div className="panel row between" style={{ marginTop: 10 }}>
        {inv.received_at ? (
          <span className="tone-ok">دخلت المواد للمخزن بتاريخ <span className="num">{inv.received_at.slice(0, 10)}</span>.</span>
        ) : (
          <>
            <span>{stockLines.length ? `${stockLines.length} مادة جاهزة تدخل المخزن.` : "ما بيه مواد مخزن بهذه الفاتورة."}</span>
            {stockLines.length > 0 && (
              <form action={receivePurchase}>
                <input type="hidden" name="id" value={inv.id} />
                <button className="btn" type="submit">استلام المواد للمخزن</button>
              </form>
            )}
          </>
        )}
      </div>}

      <h3 className="sec">التسديدات</h3>
      {payments?.length ? (
        <div className="tbl" style={{ marginBottom: 10 }}>
          <table>
            <thead><tr><th>التاريخ</th><th>الطريقة</th><th>ملاحظة</th><th className="n">المبلغ</th><th></th></tr></thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="num">{p.day}</td>
                  <td>{PAY_METHOD[p.method]}</td>
                  <td>{p.note}</td>
                  <td className="n num">{money(p.amount, p.currency)}</td>
                  <td>
                    <form action={deleteSupplierPayment}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="back" value={back} />
                      <button className="btn ghost sm" type="submit" aria-label="حذف">×</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {balance > 0 && <SupplierPayForm back={back} supplierId={s.id} invoiceId={inv.id} currency={inv.currency} amount={balance} />}

      <form action={deletePurchase} className="panel row" style={{ marginTop: 24 }}>
        <input type="hidden" name="id" value={inv.id} />
        <label className="row" style={{ fontSize: 13 }}>
          <input type="checkbox" name="confirm" value="yes" style={{ width: "auto" }} /> أؤكد حذف الفاتورة{inv.received_at ? " (المواد تنسحب من المخزن)" : ""}
        </label>
        <button className="btn danger" type="submit">حذف</button>
      </form>
    </>
  );
}
