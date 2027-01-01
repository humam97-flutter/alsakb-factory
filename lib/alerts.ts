import { cache } from "react";
import { can, type Me } from "./auth";
import { addDays, money, num, today } from "./labels";
import { hoursPerCalendarDay, partLife, type Usage } from "./machines";
import { planState } from "./maintenance";
import { supabase } from "./supabase/server";

export type AlertItem = { level: "bad" | "warn"; group: string; text: string; href: string };

// كل التنبيهات اللي تخص المستخدم حسب دوره، بمكان واحد
type Db = Awaited<ReturnType<typeof supabase>>;

export const getAlerts = cache(async (me: Me): Promise<AlertItem[]> => collectAlerts(await supabase(), me));

// نفس التنبيهات بقاعدة بيانات معينة (التقرير اليومي يستعمل حساب الخدمة)
export async function collectAlerts(db: Db, me: Pick<Me, "role">): Promise<AlertItem[]> {
  const t = today();
  const r = me.role;
  const out: AlertItem[] = [];
  const none = Promise.resolve({ data: null });

  const [orders, materials, machines, plans, maint, reqs, docs, invoices, purchases, matReqs] = await Promise.all([
    db.from("work_orders").select("id, no, product, due_date, status").in("status", ["new", "in_progress", "on_hold", "done"]).lte("due_date", addDays(t, 2)),
    db.from("materials").select("id, name, spec, qty, min_qty, unit").not("min_qty", "is", null),
    db.from("machines").select("id, code, name, status").in("status", ["broken"]),
    db.from("maintenance_plans").select("id, task, machine_id, every_days, every_hours, last_done, last_hours, next_due, machine:machines(code, name, hours_day)").eq("active", true),
    db.from("maintenance").select("id, priority").neq("state", "done"),
    can.finance(r) ? db.from("purchase_requests").select("id, description, status").in("status", ["pending", "approved"]) : none,
    can.docs(r)
      ? db.from("documents").select("id, ref_no, subject, status, due_date, expires_on").neq("status", "archived").or(`and(status.eq.pending,due_date.lte.${t}),expires_on.lte.${addDays(t, 30)}`)
      : none,
    can.finance(r) ? db.from("invoices").select("id, no, due_date, currency, customer:customers(name)").eq("cancelled", false).lt("due_date", t) : none,
    can.finance(r) ? db.from("purchase_invoices").select("id, no, due_date, currency, supplier:suppliers(name)").lte("due_date", addDays(t, 3)) : none,
    can.stock(r) ? db.from("material_requests").select("id, no").eq("status", "pending") : none,
  ]);

  for (const o of orders.data ?? []) {
    if (o.status === "done") continue;
    const late = o.due_date! < t;
    out.push({ level: late ? "bad" : "warn", group: "أوامر العمل", text: `#${o.no} ${o.product}: ${late ? "متأخر من" : "التسليم"} ${o.due_date}`, href: `/orders/${o.id}` });
  }
  for (const m of machines.data ?? []) out.push({ level: "bad", group: "المكائن", text: `${m.code}. ${m.name} عاطلة`, href: `/machines/${m.id}` });
  // الخطط بالساعات تحتاج عداد الماكنة، فنجيبه بس إذا أكو خطط بالساعات
  const hourPlans = (plans.data ?? []).filter((p) => p.every_hours);
  const usage = new Map<string, Usage>();
  if (hourPlans.length) {
    const { data: us } = await db.from("machine_usage").select("*").in("machine_id", [...new Set(hourPlans.map((p) => p.machine_id))]);
    for (const u of us ?? []) usage.set(u.machine_id, u as Usage);
  }
  for (const p of plans.data ?? []) {
    const m = p.machine as unknown as { code: string; name: string; hours_day: number };
    const s = planState(p, usage.get(p.machine_id) ?? null, Number(m?.hours_day ?? 8), t);
    if (s.tone !== "bad") continue;
    out.push({ level: "warn", group: "الصيانة", text: `${m.code}. ${m.name}: ${p.task} (${s.byHours && s.leftHours !== null ? `فاتت ${Math.round(-s.leftHours)} ساعة` : `من ${s.due}`})`, href: `/maintenance/plans/${p.id}` });
  }
  const openM = maint.data ?? [];
  const urgentM = openM.filter((x) => x.priority === "urgent").length;
  if (urgentM) out.push({ level: "bad", group: "الصيانة", text: `${urgentM} بلاغ عطل عاجل`, href: "/maintenance" });
  if (openM.length > urgentM) out.push({ level: "warn", group: "الصيانة", text: `${openM.length - urgentM} أمر صيانة مفتوح`, href: "/maintenance" });
  if (can.stock(r) || can.finance(r) || can.production(r)) {
    for (const m of (materials.data ?? []).filter((m) => Number(m.qty) <= Number(m.min_qty))) {
      out.push({ level: Number(m.qty) <= 0 ? "bad" : "warn", group: "المخزن", text: `${m.name}${m.spec ? " " + m.spec : ""}: باقي ${num(m.qty)} ${m.unit}`, href: "/stock/reorder" });
    }
  }
  const reqPend = (reqs.data ?? []).filter((x) => x.status === "pending").length;
  const reqAppr = (reqs.data ?? []).filter((x) => x.status === "approved").length;
  if (reqPend) out.push({ level: "warn", group: "المشتريات", text: `${reqPend} طلب شراء ينتظر موافقتك`, href: "/purchases/requests" });
  if (reqAppr) out.push({ level: "warn", group: "المشتريات", text: `${reqAppr} طلب شراء موافق عليه وبعده ما انشترى`, href: "/purchases/requests" });
  const mr = matReqs.data ?? [];
  if (mr.length === 1) out.push({ level: "warn", group: "المخزن", text: `طلب مواد #${mr[0].no} ينتظر موافقتك`, href: `/stock/requests/${mr[0].id}` });
  else if (mr.length > 1) out.push({ level: "warn", group: "المخزن", text: `${mr.length} طلب مواد ينتظر موافقتك`, href: "/stock/requests?status=pending" });
  for (const d of docs.data ?? []) {
    const exp = d.expires_on && d.expires_on <= addDays(t, 30);
    out.push({
      level: (exp && d.expires_on! < t) || (!exp && d.due_date && d.due_date < t) ? "bad" : "warn",
      group: "المستندات",
      text: `${d.ref_no} ${d.subject}: ${exp ? (d.expires_on! < t ? "انتهى " : "ينتهي ") + d.expires_on : "الرد مطلوب من " + d.due_date}`,
      href: `/documents/${d.id}`,
    });
  }
  // كل قسم من هذي يحتاج طلب ثاني لقاعدة البيانات؛ نشغلها كلها سوية بدل وحدة ورا وحدة
  const steps: ((out: AlertItem[]) => Promise<void>)[] = [
    async (out: AlertItem[]) => {
      // قطع المكائن اللي حان تبديلها حسب عمرها
      if (can.production(r)) {
        const [{ data: ps }, { data: ch }, { data: us }, { data: ms }] = await Promise.all([
          db.from("machine_parts").select("id, machine_id, name, life_hours, life_days, installed_on, installed_hours").eq("active", true),
          db.from("part_changes").select("part_id, day, hours_at"),
          db.from("machine_usage").select("*"),
          db.from("machines").select("id, code, name, hours_day"),
        ]);
        const uBy = new Map((us ?? []).map((u) => [u.machine_id, u as Usage]));
        const mBy = new Map((ms ?? []).map((m) => [m.id, m]));
        for (const p of ps ?? []) {
          const m = mBy.get(p.machine_id);
          const u = uBy.get(p.machine_id) ?? null;
          const l = partLife(p, ch ?? [], u ? Number(u.hours_total) : 0, hoursPerCalendarDay(u, Number(m?.hours_day ?? 8)), t);
          if (l.tone === "bad") out.push({ level: "warn", group: "الصيانة", text: `${m?.code}. ${m?.name}: حان تبديل ${p.name}`, href: `/machines/${p.machine_id}/parts/${p.id}` });
        }
      }
    },
    async (out: AlertItem[]) => {
      if (invoices.data?.length) {
        const ids = invoices.data.map((i) => i.id);
        const { data: tot } = await db.from("invoice_totals").select("invoice_id, balance").in("invoice_id", ids).gt("balance", 0);
        const bal = new Map((tot ?? []).map((x) => [x.invoice_id, Number(x.balance)]));
        for (const i of invoices.data.filter((i) => bal.has(i.id))) {
          const c = i.customer as unknown as { name: string };
          out.push({ level: "bad", group: "ديون الزبائن", text: `فاتورة #${i.no} ${c.name}: باقي ${money(bal.get(i.id), i.currency)} من ${i.due_date}`, href: `/sales/invoices/${i.id}` });
        }
      }
    },
    async (out: AlertItem[]) => {
      if (purchases.data?.length) {
        const ids = purchases.data.map((i) => i.id);
        const { data: tot } = await db.from("purchase_totals").select("invoice_id, balance").in("invoice_id", ids).gt("balance", 0);
        const bal = new Map((tot ?? []).map((x) => [x.invoice_id, Number(x.balance)]));
        for (const i of purchases.data.filter((i) => bal.has(i.id))) {
          const s = i.supplier as unknown as { name: string };
          out.push({ level: i.due_date! < t ? "bad" : "warn", group: "تسديد الموردين", text: `${s.name} #${i.no}: ${money(bal.get(i.id), i.currency)} موعده ${i.due_date}`, href: `/purchases/invoices/${i.id}` });
        }
      }
    },
    async (out: AlertItem[]) => {
      // طلبات مواد تنتظر أمين المخزن
      if (can.stock(r)) {
        const { data: mr } = await db.from("material_requests").select("id, no, needed_by").eq("status", "pending");
        for (const x of mr ?? []) {
          const late = x.needed_by && x.needed_by <= t;
          out.push({ level: late ? "bad" : "warn", group: "طلبات المواد", text: `طلب مواد #${x.no} ينتظر موافقتك${x.needed_by ? ` (مطلوب قبل ${x.needed_by})` : ""}`, href: `/stock/requests/${x.id}` });
        }
      }
    },
    async (out: AlertItem[]) => {
      // صكوك تستحق خلال 3 أيام أو فات موعدها، وصكوك راجعة
      if (can.finance(r)) {
        const { data: cq } = await db.from("cheques").select("id, direction, no, amount, currency, due_date, status, customer:customers(name), supplier:suppliers(name)")
          .or(`and(status.in.(pending,deposited),due_date.lte.${addDays(t, 3)}),status.eq.bounced`);
        for (const c of cq ?? []) {
          const who = ((c.customer ?? c.supplier) as unknown as { name: string } | null)?.name ?? "";
          const bounced = c.status === "bounced";
          out.push({
            level: bounced || c.due_date < t ? "bad" : "warn",
            group: "الصكوك",
            text: `${c.direction === "in" ? "صك وارد من" : "صك صادر إلى"} ${who} رقم ${c.no} بـ ${money(c.amount, c.currency)}: ${bounced ? "راجع" : (c.due_date < t ? "فات استحقاقه " : "يستحق ") + c.due_date}`,
            href: "/accounts/cheques",
          });
        }
      }
    },
    async (out: AlertItem[]) => {
      // أوامر شغالة كلفتها عبرت سعر بيعها
      if (can.finance(r)) {
        const { data: open } = await db.from("work_orders").select("id, no, product").in("status", ["new", "in_progress", "on_hold"]);
        if (open?.length) {
          const { data: wc } = await db.from("work_order_costs").select("order_id, cost_total, price, currency").in("order_id", open.map((o) => o.id)).gt("price", 0);
          const byId = new Map(open.map((o) => [o.id, o]));
          for (const c of wc ?? []) {
            if (Number(c.cost_total) <= Number(c.price)) continue;
            const o = byId.get(c.order_id)!;
            out.push({ level: "bad", group: "كلفة الأوامر", text: `#${o.no} ${o.product}: الكلفة ${money(c.cost_total, c.currency)} عبرت السعر ${money(c.price, c.currency)}`, href: "/accounts/jobs" });
          }
        }
      }
    },
    async (out: AlertItem[]) => {
      // قص هدره عالي خلال آخر 7 أيام
      if (can.production(r)) {
        const [{ data: cs }, { data: st }] = await Promise.all([
          db.from("cut_plans").select("id, plate_kg, scrap_kg, loss_value, order:work_orders(no)").eq("status", "done").gte("done_at", addDays(t, -7)),
          db.from("settings").select("loss_alert_pct").eq("id", 1).maybeSingle(),
        ]);
        const lim = Number(st?.loss_alert_pct ?? 20);
        for (const c of cs ?? []) {
          const waste = Number(c.plate_kg) ? (Number(c.scrap_kg) / Number(c.plate_kg)) * 100 : 0;
          if (waste > lim) {
            const o = c.order as unknown as { no: number };
            out.push({ level: "warn", group: "القص", text: `أمر #${o?.no}: هدر ${waste.toFixed(0)}% بلوح واحد (${money(c.loss_value)})`, href: `/cutting/plans/${c.id}` });
          }
        }
      }
    },
    async (out: AlertItem[]) => {
      // الجودة: مؤهلات لحام تنتهي، حالات عدم مطابقة مفتوحة، لحامات تحتاج تصليح
      if (can.production(r)) {
        const [{ data: qs }, { data: nc }, { data: rep }] = await Promise.all([
          db.from("welder_quals").select("id, process, expires_on, worker:workers(full_name)").lte("expires_on", addDays(t, 30)).gte("expires_on", addDays(t, -60)),
          db.from("ncrs").select("id").eq("status", "open"),
          db.from("welds").select("order_id, code, order:work_orders(no)").eq("status", "repair"),
        ]);
        for (const q of qs ?? []) {
          const w = q.worker as unknown as { full_name: string };
          out.push({ level: q.expires_on! < t ? "bad" : "warn", group: "الجودة", text: `مؤهل ${w?.full_name} (${q.process}) ${q.expires_on! < t ? "انتهى" : "ينتهي"} ${q.expires_on}`, href: "/quality" });
        }
        if (nc?.length) out.push({ level: "warn", group: "الجودة", text: `${nc.length} حالة عدم مطابقة مفتوحة`, href: "/quality/ncr" });
        const byOrder = new Map<string, { no: number; codes: string[] }>();
        for (const w of rep ?? []) {
          const e = byOrder.get(w.order_id) ?? { no: (w.order as unknown as { no: number })?.no, codes: [] };
          e.codes.push(w.code);
          byOrder.set(w.order_id, e);
        }
        for (const [oid, e] of byOrder) out.push({ level: "bad", group: "الجودة", text: `أمر #${e.no}: لحامات تحتاج تصليح ${e.codes.join("، ")}`, href: `/orders/${oid}/qa` });
      }
    },
    async (out: AlertItem[]) => {
      // المشاريع: خطابات ضمان تنتهي، ومناقصات قرب موعدها
      if (can.finance(r)) {
        const [{ data: gs }, { data: tn }] = await Promise.all([
          db.from("guarantees").select("id, kind, bank, expires_on, project:projects(name)").eq("status", "active").lte("expires_on", addDays(t, 30)),
          db.from("tenders").select("id, no, title, submit_due").eq("status", "preparing").lte("submit_due", addDays(t, 7)).gte("submit_due", t),
        ]);
        for (const g of gs ?? []) {
          const pn = (g.project as unknown as { name: string } | null)?.name;
          out.push({ level: g.expires_on! < t ? "bad" : "warn", group: "المشاريع", text: `خطاب ضمان ${g.bank ?? ""}${pn ? ` (${pn})` : ""} ${g.expires_on! < t ? "انتهى" : "ينتهي"} ${g.expires_on}`, href: "/projects/guarantees" });
        }
        for (const x of tn ?? []) out.push({ level: "warn", group: "المشاريع", text: `مناقصة #${x.no} ${x.title}: آخر موعد ${x.submit_due}`, href: "/projects/tenders" });
      }
    },
    async (out: AlertItem[]) => {
      // التخطيط: مراحل خلص وقتها المخطط وما خلصت
      if (can.production(r)) {
        const { data: behind } = await db.from("work_order_stages").select("order_id, name, plan_end, order:work_orders!inner(no, status)").neq("status", "done").lt("plan_end", t).in("order.status", ["new", "in_progress"]);
        const byOrder = new Map<string, { no: number; names: string[] }>();
        for (const s of behind ?? []) {
          const e = byOrder.get(s.order_id) ?? { no: (s.order as unknown as { no: number })?.no, names: [] };
          e.names.push(s.name);
          byOrder.set(s.order_id, e);
        }
        for (const [oid, e] of byOrder) out.push({ level: "warn", group: "التخطيط", text: `أمر #${e.no}: متأخر عن الخطة (${e.names.join("، ")})`, href: `/production/plan/${oid}` });
      }
    },
  ];
  const parts = await Promise.all(steps.map(async (f) => { const o: AlertItem[] = []; await f(o); return o; }));
  for (const p of parts) out.push(...p);
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "bad" ? -1 : 1));
}
