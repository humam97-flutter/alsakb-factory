import { weightProgress } from "@/lib/planning";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Pill, type IdPageProps } from "@/components/ui";
import { can, getMe } from "@/lib/auth";
import { money, num, ORDER_STATUS, PRIORITY, STAGE_STATUS, today } from "@/lib/labels";
import { supabase } from "@/lib/supabase/server";
import { addStage, deleteStage, setStage } from "../actions";
import { invoiceFrom } from "../../sales/actions";
import { setStageWork } from "../../production/actions";
import { OrderFiles } from "./files";
import { OrderQuality } from "./quality";
import { OrderCutting } from "./cutting";
import { waLink } from "@/lib/share";
import { OrderBom, OrderReadiness, StageMore, type Log } from "./production";
import { applyRouting, duplicateOrder, holdOrder, moveStage, resumeOrder, routingFromOrder } from "../../production/wo-actions";

export default async function OrderPage({ params, searchParams }: IdPageProps) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  const me = await getMe();
  const db = await supabase();
  const [{ data: o }, { data: stages }, { data: moves }, { data: cost }, { data: machines }, { data: workers }] = await Promise.all([
    db.from("work_orders").select("*, owner:workers(full_name)").eq("id", id).maybeSingle(),
    db.from("work_order_stages").select("*, machine:machines(name)").eq("order_id", id).order("position"),
    db.from("stock_moves").select("id, day, qty, unit_price, material:materials(name, unit, currency)").eq("order_id", id).eq("kind", "issue").order("day"),
    db.from("work_order_costs").select("*").eq("order_id", id).maybeSingle(),
    db.from("machines").select("id, code, name"),
    db.from("workers").select("id, full_name").eq("active", true).order("full_name"),
  ]);
  const [{ data: logsRaw }, { data: routings }] = await Promise.all([
    db.from("stage_time_logs").select("id, stage_id, worker_id, kind, reason, started_at, ended_at, minutes, note").eq("order_id", id).order("started_at"),
    db.from("routings").select("id, name").eq("active", true).order("position"),
  ]);
  const logs = (logsRaw ?? []) as Log[];
  const { data: dnotes } = await db.from("delivery_notes").select("id, no, day, lines:delivery_lines(qty)").eq("order_id", id).order("no");
  const { data: drws } = await db.from("drawings").select("id, no, title, customer_ref").eq("order_id", id).order("no");
  const { data: cuts } = await db.from("cut_plans").select("material_cost").eq("order_id", id).eq("status", "done");
  const plateCost = (cuts ?? []).reduce((a, c) => a + Number(c.material_cost), 0);
  const { data: est } = can.finance(me.role) ? await db.from("estimates").select("id, no").eq("order_id", id).maybeSingle() : { data: null };
  const { data: direct } = can.finance(me.role)
    ? await db.from("purchase_invoices").select("id, no, day, currency, supplier:suppliers(name)").eq("order_id", id).eq("kind", "order").order("day")
    : { data: null };
  const { data: estT } = est ? await db.from("estimate_totals").select("direct").eq("estimate_id", est.id).maybeSingle() : { data: null };
  const wName = new Map((workers ?? []).map((w) => [w.id, w.full_name]));
  if (!o) notFound();
  const mName = new Map((machines ?? []).map((m) => [m.id, m.name]));
  const late = o.due_date && o.due_date < today() && !["done", "delivered", "cancelled"].includes(o.status);
  const owner = o.owner as { full_name: string } | null;
  const cur = cost?.currency ?? "IQD";
  const profit = cost?.price != null ? Number(cost.price) - Number(cost.cost_total) : null;

  const info: [string, React.ReactNode][] = [
    ["الزبون", o.client],
    ["هاتف الزبون", o.client_phone],
    ["رقم طلب الزبون", o.po_no && <span className="num" key="po">{o.po_no}</span>],
    ["رقم خريطة الزبون", o.drawing_ref && <span className="num" key="dw">{o.drawing_ref}</span>],
    ["الكمية", o.qty ? `${num(o.qty)} ${o.unit ?? ""}` : null],
    ["تاريخ البدء", o.start_date],
    ["موعد التسليم", o.due_date],
    ["الأولوية", <Pill key="p" map={PRIORITY} value={o.priority} />],
    ["المسؤول", owner?.full_name],
    ["المكائن", (o.machines as string[]).map((m) => mName.get(m)).filter(Boolean).join("، ")],
  ];

  return (
    <>
      <Alert error={error} ok={ok} />
      <div className="bar">
        <h2>
          أمر عمل #{o.no} · {o.product}
        </h2>
        <Pill map={ORDER_STATUS} value={o.status} />
        {late && <span className="pill tone-bad">متأخر</span>}
      </div>
      <div className="actions noprint" style={{ marginTop: 0, marginBottom: 14 }}>
        {can.production(me.role) && (
          <Link className="btn" href={`/orders/${o.id}/edit`}>
            تعديل
          </Link>
        )}
        {!can.stock(me.role) && (
          <Link className="btn ghost" href={`/stock/requests/new?order=${o.id}`}>
            طلب مواد لهذا الأمر
          </Link>
        )}
        {can.stock(me.role) && (
          <>
            <Link className="btn ghost" href={`/stock/vouchers/new?kind=issue&order=${o.id}`}>
              صرف مواد لهذا الأمر
            </Link>
            <Link className="btn ghost" href={`/stock/vouchers/new?kind=return&order=${o.id}`}>
              إرجاع مواد زايدة
            </Link>
          </>
        )}
        <Link className="btn ghost" href={`/production/plan/${o.id}`}>
          خطة الإنتاج
        </Link>
        <Link className="btn ghost" href={`/orders/${o.id}/qa`}>
          الجودة واللحام
        </Link>
        <Link className="btn ghost" href={`/orders/${o.id}/print`}>
          ورقة الشغل للطباعة
        </Link>
        {can.requests(me.role) && (
          <Link className="btn ghost" href={`/deliveries/new?order=${o.id}`}>
            وصل تسليم
          </Link>
        )}
        <a
          className="btn ghost"
          target="_blank"
          rel="noopener"
          href={waLink(
            o.client_phone,
            `معمل السكب الحديدي\nأمر عمل #${o.no}: ${o.product}\nالحالة: ${ORDER_STATUS[o.status]?.label}` +
              `\nالمراحل المنجزة: ${(stages ?? []).filter((s) => s.status === "done").length} من ${(stages ?? []).length}` +
              (o.due_date ? `\nموعد التسليم: ${o.due_date}` : ""),
          )}
        >
          إرسال الحالة بالواتساب
        </a>
        {can.finance(me.role) && (
          <form action={invoiceFrom}>
            <input type="hidden" name="order_id" value={o.id} />
            <button className="btn ghost" type="submit">إصدار فاتورة</button>
          </form>
        )}
      </div>

      {o.status === "on_hold" && (
        <div className="alert" role="status" style={{ marginBottom: 10 }}>
          الأمر متوقف{o.hold_reason ? `: ${o.hold_reason}` : ""}
          {can.production(me.role) && (
            <form action={resumeOrder} style={{ display: "inline", marginInlineStart: 10 }}>
              <input type="hidden" name="order_id" value={o.id} />
              <button className="btn sm" type="submit">▶ استئناف</button>
            </form>
          )}
        </div>
      )}
      {can.production(me.role) && (
        <div className="row noprint" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
          {["new", "in_progress"].includes(o.status) && (
            <form action={holdOrder} className="row" style={{ gap: 4 }}>
              <input type="hidden" name="order_id" value={o.id} />
              <input name="reason" placeholder="سبب الإيقاف" aria-label="سبب الإيقاف" style={{ width: 160 }} list="hold-reasons" />
              <datalist id="hold-reasons">
                {["انتظار مواد", "انتظار موافقة الزبون", "تعديل بالخريطة", "انتظار دفعة", "عطل ماكنة"].map((r) => <option key={r} value={r} />)}
              </datalist>
              <button className="btn ghost sm" type="submit">⏸ إيقاف الأمر</button>
            </form>
          )}
          {!(stages ?? []).some((s) => s.status !== "waiting") && (routings ?? []).length > 0 && (
            <form action={applyRouting} className="row" style={{ gap: 4 }}>
              <input type="hidden" name="order_id" value={o.id} />
              <select name="routing_id" aria-label="مسار التصنيع" defaultValue={o.routing_id ?? ""} style={{ width: 170 }}>
                <option value="">مسار تصنيع جاهز…</option>
                {(routings ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <button className="btn ghost sm" type="submit">تطبيق المسار</button>
            </form>
          )}
          <form action={duplicateOrder}>
            <input type="hidden" name="order_id" value={o.id} />
            <button className="btn ghost sm" type="submit">⧉ نسخ الأمر</button>
          </form>
          {(stages ?? []).length > 0 && (
            <form action={routingFromOrder}>
              <input type="hidden" name="order_id" value={o.id} />
              <button className="btn ghost sm" type="submit">حفظ المراحل كمسار</button>
            </form>
          )}
        </div>
      )}

      <div className="panel kv">
        {info
          .filter(([, v]) => v)
          .map(([l, v]) => (
            <div key={l}>
              <span>{l}</span>
              <b style={{ fontWeight: 500 }}>{v}</b>
            </div>
          ))}
      </div>
      {o.notes && (
        <div className="panel" style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>
          {o.notes}
        </div>
      )}

      {drws && drws.length > 0 && (
        <p className="meta" style={{ marginTop: 10 }}>
          المخططات: {drws.map((w, i) => (
            <span key={w.id}>{i > 0 && "، "}<span className="num">م{w.no}</span> {w.title}{w.customer_ref && <> (<span className="num">{w.customer_ref}</span>)</>}</span>
          ))}
        </p>
      )}

      <OrderReadiness order={o} stages={stages ?? []} />

      <OrderFiles orderId={o.id} canEdit={can.production(me.role)} />

      <h3 className="sec">مراحل العمل <span className="meta num">· الإنجاز بالوزن {weightProgress(stages ?? [])}%</span></h3>
      <div className="panel">
        <ol className="stages">
          {(stages ?? []).map((s) => (
            <li key={s.id}>
              <span className="name">
                {s.position}. {s.name}
                {s.machine && <span className="meta"> · {(s.machine as { name: string }).name}</span>}
              </span>
              {s.done_at && <span className="meta num">{new Date(s.done_at).toLocaleDateString("en-CA")}</span>}
              {can.stages(me.role) ? (
                <form action={setStageWork} className="row" style={{ gap: 4 }}>
                  <input type="hidden" name="order_id" value={o.id} />
                  <input type="hidden" name="stage_id" value={s.id} />
                  <input type="hidden" name="machine_id" value={s.machine_id ?? ""} />
                  <select name="worker_id" defaultValue={s.worker_id ?? ""} aria-label={`منفذ ${s.name}`} style={{ width: 120 }}>
                    <option value="">المنفذ</option>
                    {(workers ?? []).map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
                  </select>
                  <input name="hours" type="number" step="0.25" min="0" defaultValue={s.hours ?? ""} placeholder="ساعات" aria-label={`ساعات ${s.name}`} style={{ width: 80 }} />
                  <button className="btn ghost sm" type="submit">حفظ</button>
                </form>
              ) : (
                (s.hours || s.worker_id) && <span className="meta">{s.worker_id ? wName.get(s.worker_id) : ""}{s.hours ? ` · ${s.hours} ساعة` : ""}</span>
              )}
              {can.stages(me.role) ? (
                <form action={setStage} className="seg" role="group" aria-label={`حالة ${s.name}`}>
                  <input type="hidden" name="order_id" value={o.id} />
                  <input type="hidden" name="stage_id" value={s.id} />
                  {Object.entries(STAGE_STATUS).map(([k, v]) => (
                    <button key={k} type="submit" name="status" value={k} className={`tone-${v.tone}`} aria-pressed={s.status === k}>
                      {v.label}
                    </button>
                  ))}
                </form>
              ) : (
                <Pill map={STAGE_STATUS} value={s.status} />
              )}
              {can.production(me.role) && (
                <span className="seg" role="group" aria-label="ترتيب">
                  {(["up", "down"] as const).map((d) => (
                    <form key={d} action={moveStage} style={{ display: "contents" }}>
                      <input type="hidden" name="order_id" value={o.id} />
                      <input type="hidden" name="stage_id" value={s.id} />
                      <input type="hidden" name="dir" value={d} />
                      <button type="submit" aria-label={d === "up" ? "لفوق" : "لجوه"}>{d === "up" ? "↑" : "↓"}</button>
                    </form>
                  ))}
                </span>
              )}
              {can.production(me.role) && (
                <form action={deleteStage}>
                  <input type="hidden" name="order_id" value={o.id} />
                  <input type="hidden" name="stage_id" value={s.id} />
                  <button className="btn ghost sm" type="submit" aria-label={`حذف مرحلة ${s.name}`}>
                    ×
                  </button>
                </form>
              )}
              <StageMore s={s} orderId={o.id} orderQty={o.qty ? Number(o.qty) : null} logs={logs.filter((l) => l.stage_id === s.id)} workers={workers ?? []} wName={wName} canEdit={can.production(me.role)} canWork={can.stages(me.role)} />
            </li>
          ))}
        </ol>
        {can.production(me.role) && (
          <form action={addStage} className="row" style={{ marginTop: 10 }}>
            <input type="hidden" name="order_id" value={o.id} />
            <input name="name" placeholder="مرحلة إضافية، مثلاً: خراطة" style={{ flex: "1 1 180px", width: "auto" }} aria-label="اسم المرحلة" />
            <select name="machine_id" style={{ flex: "1 1 160px", width: "auto" }} aria-label="الماكنة">
              <option value="">بدون ماكنة</option>
              {(machines ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <button className="btn ghost" type="submit">
              إضافة مرحلة
            </button>
          </form>
        )}
      </div>

      <OrderBom orderId={o.id} canEdit={can.production(me.role) || can.stock(me.role)} stages={(stages ?? []).map((s) => ({ id: s.id, name: s.name }))} />

      <OrderCutting orderId={o.id} role={me.role} />

      <OrderQuality orderId={o.id} role={me.role} machines={machines ?? []} />

      <h3 className="sec">المواد المصروفة</h3>
      {moves?.length ? (
        <div className="tbl">
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>المادة</th>
                <th className="n">الكمية</th>
                <th className="n">القيمة</th>
              </tr>
            </thead>
            <tbody>
              {moves.map((m) => {
                const mat = m.material as unknown as { name: string; unit: string; currency: string };
                return (
                  <tr key={m.id}>
                    <td className="num">{m.day}</td>
                    <td>{mat?.name}</td>
                    <td className="n num">
                      {num(m.qty)} {mat?.unit}
                    </td>
                    <td className="n num">{money(Number(m.qty) * Number(m.unit_price), mat?.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">لم تُصرف مواد على هذا الأمر بعد. أمين المخزن يسجل الصرف من صفحة المخزن.</div>
      )}

      {(dnotes ?? []).length > 0 && (
        <>
          <h3 className="sec">التسليم{o.qty ? ` · انسلم ${num((dnotes ?? []).reduce((a, d) => a + ((d.lines ?? []) as { qty: number }[]).reduce((b, l) => b + Number(l.qty), 0), 0))} من ${num(o.qty)} ${o.unit ?? ""}` : ""}</h3>
          <ul className="stages">
            {(dnotes ?? []).map((d) => (
              <li key={d.id}>
                <span className="name"><Link href={`/deliveries/${d.id}`}>وصل تسليم #{d.no}</Link> <span className="meta num">{d.day}</span></span>
                <span className="meta">{num(((d.lines ?? []) as { qty: number }[]).reduce((b, l) => b + Number(l.qty), 0))}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {can.finance(me.role) && (
        <>
          <h3 className="sec">الكلفة والربح</h3>
          {cost ? (
            <div className="tbl">
              <table>
                <tbody>
                  <tr><td>مواد مصروفة من المخزن</td><td className="n num">{money(Number(cost.cost_material) - plateCost, cur)}</td></tr>
                  {plateCost > 0 && <tr><td>ألواح مقصوصة (ناقص البقايا وبيع السكراب)</td><td className="n num">{money(plateCost, cur)}</td></tr>}
                  {Number(cost.cut_loss) > 0 && <tr><td className="meta">منها خسارة هدر القص</td><td className="n num meta">{money(cost.cut_loss, cur)}</td></tr>}
                  {Number(cost.cost_direct ?? 0) > 0 && <tr><td>مشتريات مباشرة للأمر</td><td className="n num">{money(cost.cost_direct, cur)}</td></tr>}
                  <tr><td>أجور العمال</td><td className="n num">{money(cost.cost_labor, cur)}</td></tr>
                  <tr><td>ساعات المكائن × كلفة الساعة</td><td className="n num">{money(cost.cost_machine_hours, cur)}</td></tr>
                  <tr><td>كهرباء وتشغيل (يدوي)</td><td className="n num">{money(cost.cost_machine, cur)}</td></tr>
                  <tr><td>كلف أخرى</td><td className="n num">{money(cost.cost_other, cur)}</td></tr>
                  <tr><td><b>مجموع الكلفة</b></td><td className="n num"><b>{money(cost.cost_total, cur)}</b></td></tr>
                  {est && estT && (
                    <tr>
                      <td className="meta">المقدّر بـ<Link href={`/sales/estimates/${est.id}`}>التقدير #{est.no}</Link></td>
                      <td className={`n num ${Number(cost.cost_total) > Number(estT.direct) ? "neg" : "meta"}`}>
                        {money(estT.direct, cur)} ({Number(estT.direct) ? `${Number(cost.cost_total) >= Number(estT.direct) ? "+" : ""}${(((Number(cost.cost_total) - Number(estT.direct)) / Number(estT.direct)) * 100).toFixed(0)}%` : ""})
                      </td>
                    </tr>
                  )}
                  <tr><td>سعر البيع</td><td className="n num">{money(cost.price, cur)}</td></tr>
                  {profit !== null && (
                    <>
                      <tr>
                        <td><b>الربح</b></td>
                        <td className={`n num ${profit < 0 ? "neg" : "pos"}`}>
                          <b>{money(profit, cur)}</b>
                          {Number(cost.price) > 0 && ` (${Math.round((profit / Number(cost.price)) * 100)}%)`}
                        </td>
                      </tr>
                      <tr><td>المستلم من الزبون</td><td className="n num">{money(cost.paid, cur)}</td></tr>
                      <tr>
                        <td>الباقي على الزبون</td>
                        <td className="n num neg">{money(Number(cost.price) - Number(cost.paid), cur)}</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">لم يُسجل سعر أو كلف لهذا الأمر. أضفها من «تعديل».</div>
          )}
          <p className="meta">ملاحظة: قيمة المواد بعملة كل مادة؛ إذا خلطت دينار ودولار على نفس الأمر، وحّد العملة بسعر المادة.</p>

          <h3 className="sec">مشتريات مباشرة لهذا الأمر</h3>
          {direct?.length ? (
            <ul className="stages">
              {direct.map((d) => (
                <li key={d.id}>
                  <span className="name"><Link href={`/purchases/invoices/${d.id}`}>فاتورة شراء #{d.no}</Link> <span className="meta">{(d.supplier as unknown as { name: string } | null)?.name} · <span className="num">{d.day}</span></span></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="meta">الأشياء اللي تنشترى لهذا الأمر وما تدخل المخزن، كلفتها تنضاف للأمر.</p>
          )}
          <Link className="btn ghost sm" href={`/purchases/invoices/new?order=${o.id}`}>+ شراء مباشر لهذا الأمر</Link>
        </>
      )}
    </>
  );
}
