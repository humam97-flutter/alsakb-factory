-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- أنواع المشتريات: مواد للعمل، مواد استهلاكية، أصول وعدد، شراء مباشر لأمر عمل، خدمات ومصاريف

-- =====================================================================
-- نوع الفاتورة والطلب
-- =====================================================================
-- الفواتير القديمة: نحدد نوعها من بنودها، مرة وحدة بس لما ينضاف العمود
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'purchase_invoices' and column_name = 'kind') then
    alter table purchase_invoices add column kind text not null default 'materials';
    update purchase_invoices i set kind = case
        when exists (select 1 from purchase_lines l where l.invoice_id = i.id and l.material_id is not null) then 'materials'
        when exists (select 1 from purchase_lines l where l.invoice_id = i.id and l.asset_id is not null) then 'assets'
        when exists (select 1 from purchase_lines l where l.invoice_id = i.id) then 'services'
        else 'materials' end;
  end if;
end $$;
alter table purchase_invoices add column if not exists order_id uuid references work_orders (id) on delete set null;
alter table purchase_invoices drop constraint if exists purchase_invoices_kind_check;
alter table purchase_invoices add constraint purchase_invoices_kind_check
  check (kind in ('materials', 'consumables', 'assets', 'order', 'services'));
create index if not exists purchase_invoices_order on purchase_invoices (order_id) where order_id is not null;

alter table purchase_requests add column if not exists kind text not null default 'materials';
alter table purchase_requests add column if not exists order_id uuid references work_orders (id) on delete set null;
alter table purchase_requests drop constraint if exists purchase_requests_kind_check;
alter table purchase_requests add constraint purchase_requests_kind_check
  check (kind in ('materials', 'consumables', 'assets', 'order', 'services'));

-- =====================================================================
-- كلفة الأمر: نفس 0011 ويا الشراء المباشر للأمر (بعملة الأمر)
-- =====================================================================
create or replace view work_order_costs with (security_invoker = true) as
with direct as (
  select i.order_id, i.currency, sum(t.total) as total
  from purchase_invoices i join purchase_totals t on t.invoice_id = i.id
  where i.kind = 'order' and i.order_id is not null
  group by 1, 2
), rate as (select coalesce((select usd_rate from settings where id = 1), 1500) as r)
select
  o.id as order_id,
  coalesce((select sum(m.qty * m.unit_price) from stock_moves m where m.order_id = o.id and m.kind = 'issue'), 0)
    + coalesce((select sum(c.material_cost) from cut_plans c where c.order_id = o.id and c.status = 'done'), 0) as cost_material,
  f.cost_labor, f.cost_machine, f.cost_other, f.price, f.paid, f.currency,
  coalesce((select sum(m.qty * m.unit_price) from stock_moves m where m.order_id = o.id and m.kind = 'issue'), 0)
    + coalesce((select sum(c.material_cost) from cut_plans c where c.order_id = o.id and c.status = 'done'), 0)
    + f.cost_labor + f.cost_machine + f.cost_other
    + coalesce((select sum(s.hours * mc.hour_rate) from work_order_stages s join machines mc on mc.id = s.machine_id
                where s.order_id = o.id and s.hours is not null), 0)
    + coalesce(dp.amount, 0) as cost_total,
  coalesce((select sum(s.hours * mc.hour_rate) from work_order_stages s join machines mc on mc.id = s.machine_id
            where s.order_id = o.id and s.hours is not null), 0) as cost_machine_hours,
  coalesce((select sum(c.loss_value) from cut_plans c where c.order_id = o.id and c.status = 'done'), 0) as cut_loss,
  coalesce(dp.amount, 0) as cost_direct
from work_orders o
join work_order_finance f on f.order_id = o.id
left join lateral (
  select sum(case when d.currency = f.currency then d.total
                  when d.currency = 'USD' then d.total * (select r from rate)
                  else round(d.total / (select r from rate), 2) end) as amount
  from direct d where d.order_id = o.id
) dp on true;

-- =====================================================================
-- التقرير الشهري: نفس 0021، بس الشراء المباشر للأمر ينحسب «مواد» مو «خدمات»
-- =====================================================================
create or replace view monthly_pnl with (security_invoker = true) as
with m as (
  select date_trunc('month', i.day)::date as month, i.currency, sum(t.total) as revenue, 0::numeric as materials, 0::numeric as wages,
         0::numeric as expenses, 0::numeric as maintenance, 0::numeric as services, 0::numeric as depreciation
  from invoices i join invoice_totals t on t.invoice_id = i.id where not i.cancelled group by 1, 2
  union all
  select date_trunc('month', day)::date, currency, -sum(amount), 0, 0, 0, 0, 0, 0 from credit_notes group by 1, 2
  union all
  select date_trunc('month', s.day)::date, mt.currency, 0, sum(s.qty * s.unit_price), 0, 0, 0, 0, 0
  from stock_moves s join materials mt on mt.id = s.material_id where s.kind = 'issue' and s.maintenance_id is null group by 1, 2
  union all
  select date_trunc('month', i.day)::date, i.currency, 0, sum(l.qty * l.unit_price), 0, 0, 0, 0, 0
  from purchase_lines l join purchase_invoices i on i.id = l.invoice_id
  where i.kind = 'order' and l.material_id is null and l.asset_id is null group by 1, 2
  union all
  select month, currency, 0, 0, sum(earned + bonus - deduction), 0, 0, 0, 0 from monthly_payroll group by 1, 2
  union all
  select date_trunc('month', day)::date, currency, 0, 0, 0, sum(amount), 0, 0, 0 from expenses group by 1, 2
  union all
  select date_trunc('month', day)::date, 'IQD', 0, 0, 0, 0, sum(cost_total), 0, 0 from maintenance_costs group by 1, 2
  union all
  select date_trunc('month', i.day)::date, i.currency, 0, 0, 0, 0, 0, sum(l.qty * l.unit_price), 0
  from purchase_lines l join purchase_invoices i on i.id = l.invoice_id
  where i.kind <> 'order' and l.material_id is null and l.asset_id is null group by 1, 2
  union all
  select month, currency, 0, 0, 0, 0, 0, 0, sum(amount) from asset_depreciation_monthly group by 1, 2
)
select month, currency,
  sum(revenue) as revenue, sum(materials) as materials, sum(wages) as wages,
  sum(expenses) as expenses, sum(maintenance) as maintenance, sum(services) as services,
  sum(revenue) - sum(materials) - sum(wages) - sum(expenses) - sum(maintenance) - sum(services) - sum(depreciation) as profit,
  sum(depreciation) as depreciation
from m group by month, currency;

-- =====================================================================
-- مشتريات كل شهر حسب النوع
-- =====================================================================
create or replace view purchase_kind_monthly with (security_invoker = true) as
select date_trunc('month', i.day)::date as month, i.kind, i.currency,
       count(*) as invoices, sum(t.total) as total, sum(t.balance) as balance
from purchase_invoices i join purchase_totals t on t.invoice_id = i.id
group by 1, 2, 3;

grant select on work_order_costs, monthly_pnl, purchase_kind_monthly to authenticated;
