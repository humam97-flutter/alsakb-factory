-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- الأصول الثابتة، المخزنين (الرئيسي للمواد الاستهلاكية، والأدوات والأصول)، حسابات البناء، وطلب المواد بموافقة أمين المخزن

-- =====================================================================
-- الأصول الثابتة
-- =====================================================================
create sequence if not exists asset_code start 1;
create table if not exists assets (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default 'A-' || lpad(nextval('asset_code')::text, 4, '0'),
  name text not null,
  category text not null default 'equipment'
    check (category in ('machines', 'equipment', 'tools', 'vehicles', 'furniture', 'computers', 'buildings', 'other')),
  purchase_day date not null default current_date,
  cost numeric(16, 2) not null check (cost >= 0),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  life_years numeric(5, 2) not null default 5 check (life_years > 0),  -- العمر الإنتاجي
  salvage numeric(16, 2) not null default 0 check (salvage >= 0),       -- القيمة بنهاية العمر
  supplier_id uuid references suppliers (id) on delete set null,
  purchase_invoice_id uuid references purchase_invoices (id) on delete set null,
  machine_id uuid references machines (id) on delete set null,
  serial_no text,
  location text,
  custodian text,   -- المسؤول عنه أو اللي بعهدته
  status text not null default 'active' check (status in ('active', 'repair', 'disposed', 'sold')),
  disposed_on date,
  disposal_value numeric(16, 2),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  check (status in ('active', 'repair') or disposed_on is not null)
);

-- البند بفاتورة الشراء اللي صار أصل ما ينحسب مصروف كامل، ينحسب بس اندثاره كل شهر
alter table purchase_lines add column if not exists asset_id uuid references assets (id) on delete set null;

-- الاندثار بالقسط الثابت لكل شهر، من شهر الشراء لحد نهاية العمر أو البيع أو الشطب، ولحد الشهر الحالي
create or replace view asset_depreciation_monthly with (security_invoker = true) as
select a.id as asset_id, a.currency, m::date as month,
       round((a.cost - least(a.salvage, a.cost)) / (a.life_years * 12), 2) as amount
from assets a,
     generate_series(date_trunc('month', a.purchase_day),
                     least(date_trunc('month', a.purchase_day) + make_interval(months => ceil(a.life_years * 12)::int - 1),
                           coalesce(date_trunc('month', a.disposed_on) - interval '1 month', 'infinity'::timestamp),
                           date_trunc('month', current_date)),
                     interval '1 month') m;

-- يننشئ من جديد لأن a.* تتغير لما ينضاف عمود للأصول
drop view if exists asset_values;
create view asset_values with (security_invoker = true) as
select a.*,
       coalesce(d.total, 0) as depreciated,
       a.cost - coalesce(d.total, 0) as book_value,
       round((a.cost - least(a.salvage, a.cost)) / (a.life_years * 12), 2) as monthly
from assets a
left join lateral (select sum(amount) as total from asset_depreciation_monthly where asset_id = a.id) d on true;

-- التقرير الشهري: البنود اللي صارت أصول تطلع من «الخدمات»، والاندثار عمود جديد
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
  select month, currency, 0, 0, sum(earned + bonus - deduction), 0, 0, 0, 0 from monthly_payroll group by 1, 2
  union all
  select date_trunc('month', day)::date, currency, 0, 0, 0, sum(amount), 0, 0, 0 from expenses group by 1, 2
  union all
  select date_trunc('month', day)::date, 'IQD', 0, 0, 0, 0, sum(cost_total), 0, 0 from maintenance_costs group by 1, 2
  union all
  select date_trunc('month', i.day)::date, i.currency, 0, 0, 0, 0, 0, sum(l.qty * l.unit_price), 0
  from purchase_lines l join purchase_invoices i on i.id = l.invoice_id where l.material_id is null and l.asset_id is null group by 1, 2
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
-- المخزنين
-- =====================================================================
create table if not exists stores (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'main' check (kind in ('main', 'tools')),  -- الرئيسي للمواد الاستهلاكية، والثاني للأدوات والأصول
  is_default boolean not null default false,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);
create unique index if not exists stores_default on stores (is_default) where is_default;

-- إذا انطبقت النسخة الأولى من هذا الملف (مخزن المعمل + مخزن المواد الاستهلاكية): نحولها للترتيب الجديد
-- المخزن الرئيسي صار للمواد الاستهلاكية، فمواد المخزن الاستهلاكي القديم تنتقل له، والمخزن القديم يصير مخزن الأدوات والأصول
alter table stores drop constraint if exists stores_kind_check;
do $$
declare
  m uuid;
begin
  if exists (select 1 from stores where kind = 'consumable') then
    select id into m from stores where kind = 'main' order by is_default desc limit 1;
    if m is not null then
      update materials set store_id = m where store_id in (select id from stores where kind = 'consumable');
      if to_regclass('public.stock_vouchers') is not null and exists (select 1 from information_schema.columns where table_name = 'stock_vouchers' and column_name = 'store_id') then
        update stock_vouchers set store_id = m where store_id in (select id from stores where kind = 'consumable');
      end if;
      if to_regclass('public.material_requests') is not null then
        update material_requests set store_id = m where store_id in (select id from stores where kind = 'consumable');
      end if;
    end if;
    update stores set kind = 'tools', name = 'مخزن الأدوات والأصول' where kind = 'consumable' and name = 'مخزن المواد الاستهلاكية';
    update stores set kind = 'tools' where kind = 'consumable';
  end if;
  update stores set name = 'المخزن الرئيسي (المواد الاستهلاكية)' where kind = 'main' and name = 'مخزن المعمل';
end $$;
alter table stores add constraint stores_kind_check check (kind in ('main', 'tools'));
insert into stores (name, kind, is_default)
select 'المخزن الرئيسي (المواد الاستهلاكية)', 'main', true where not exists (select 1 from stores where kind = 'main');
insert into stores (name, kind)
select 'مخزن الأدوات والأصول', 'tools' where not exists (select 1 from stores where kind = 'tools');

alter table materials add column if not exists store_id uuid references stores (id) on delete restrict;
update materials set store_id = (select id from stores where is_default) where store_id is null;
alter table stock_vouchers add column if not exists store_id uuid references stores (id) on delete set null;

-- الأصل (عدة، معدات، ماكنة صغيرة...) ممكن ينحفظ بمخزن الأدوات
alter table assets add column if not exists store_id uuid references stores (id) on delete set null;

-- المادة بدون مخزن تروح للمخزن الرئيسي
create or replace function default_store() returns trigger language plpgsql set search_path = public as $$
begin
  if new.store_id is null then
    select id into new.store_id from stores where is_default;
  end if;
  return new;
end $$;
drop trigger if exists materials_store on materials;
create trigger materials_store before insert or update on materials for each row execute function default_store();

-- =====================================================================
-- طلب المواد: أي قسم يطلب، وأمين المخزن يوافق ويصرف أو يرفض
-- =====================================================================
create sequence if not exists matreq_no start 1;
create table if not exists material_requests (
  id uuid primary key default gen_random_uuid(),
  no int not null unique default nextval('matreq_no'),
  store_id uuid references stores (id) on delete set null,
  order_id uuid references work_orders (id) on delete set null,
  requester text,   -- اسم اللي يستلم بالورشة
  needed_by date,
  note text,
  status text not null default 'pending' check (status in ('pending', 'issued', 'rejected', 'cancelled')),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decision_note text,
  voucher_id uuid references stock_vouchers (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create table if not exists material_request_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references material_requests (id) on delete cascade,
  material_id uuid not null references materials (id) on delete restrict,
  qty numeric(14, 3) not null check (qty > 0),
  issued_qty numeric(14, 3)
);
create index if not exists material_requests_status on material_requests (status);
create index if not exists material_request_lines_req on material_request_lines (request_id);

-- الموافقة: يصرف الكميات المكتوبة (ممكن أقل من المطلوب) بسند صرف واحد
-- p_lines = [{line_id, qty}]
create or replace function approve_material_request(p_id uuid, p_lines jsonb, p_note text) returns uuid
language plpgsql set search_path = public as $$
declare
  r material_requests;
  v uuid;
  items jsonb;
begin
  if not has_role('manager', 'storekeeper') then
    raise exception 'الموافقة لأمين المخزن أو المدير' using errcode = '42501';
  end if;
  select * into r from material_requests where id = p_id for update;
  if r.id is null then raise exception 'الطلب غير موجود'; end if;
  if r.status <> 'pending' then raise exception 'الطلب مو بالانتظار'; end if;
  update material_request_lines l set issued_qty = coalesce((x->>'qty')::numeric, 0)
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x
  where l.request_id = p_id and l.id = (x->>'line_id')::uuid;
  select jsonb_agg(jsonb_build_object('material_id', material_id, 'qty', issued_qty))
    into items from material_request_lines where request_id = p_id and coalesce(issued_qty, 0) > 0;
  if items is null then raise exception 'ما كتبت أي كمية للصرف. إذا ما تريد تصرف، ارفض الطلب'; end if;
  v := create_stock_voucher('issue', current_date, r.order_id, null, r.requester,
                            'طلب مواد #' || r.no || coalesce(' · ' || p_note, ''), items);
  update stock_vouchers set store_id = r.store_id where id = v;
  update material_requests set status = 'issued', voucher_id = v, decided_by = auth.uid(), decided_at = now(), decision_note = p_note
  where id = p_id;
  return v;
end $$;

-- =====================================================================
-- حسابات البناء: مشاريع بناء المعمل نفسه (هنكر، مكاتب، أرضيات...)
-- المصروف يطلع من الصندوق، بس ما ينحسب مصروف بالربح الشهري. لما يخلص البناء يتحول أصل «مباني» وينحسب اندثاره
-- =====================================================================
create sequence if not exists build_no start 1;
create table if not exists build_projects (
  id uuid primary key default gen_random_uuid(),
  no int not null unique default nextval('build_no'),
  name text not null,
  location text,
  contractor text,
  budget numeric(16, 2),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  start_day date default current_date,
  end_day date,
  status text not null default 'active' check (status in ('planned', 'active', 'paused', 'done')),
  asset_id uuid references assets (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create table if not exists build_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references build_projects (id) on delete cascade,
  day date not null default current_date,
  category text not null default 'materials'
    check (category in ('materials', 'labor', 'contractor', 'equipment', 'design', 'permits', 'other')),
  description text not null,
  qty numeric(14, 3),
  unit text,
  amount numeric(16, 2) not null check (amount > 0),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  payee text,   -- المورد أو المقاول أو العامل
  method text not null default 'cash' check (method in ('cash', 'transfer', 'cheque')),
  account_id uuid references money_accounts (id) on delete restrict,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create index if not exists build_entries_project on build_entries (project_id, day);
drop trigger if exists build_entries_account on build_entries;
create trigger build_entries_account before insert or update on build_entries for each row execute function check_account_currency();

create or replace view build_totals with (security_invoker = true) as
select p.id as project_id, p.currency,
       coalesce(sum(e.amount) filter (where e.currency = p.currency), 0) as spent,
       coalesce(sum(e.amount) filter (where e.currency <> p.currency), 0) as spent_other,
       count(e.id) as entries
from build_projects p left join build_entries e on e.project_id = p.id
group by p.id;

-- دفتر الصندوق: نفس 0020 ويا مصاريف البناء
create or replace view cash_ledger with (security_invoker = true) as
with d as (select currency, id from money_accounts where is_default)
select 'customer' as source, p.id, p.day, p.amount as amount, p.currency, p.method,
       'قبض من ' || c.name as description, p.created_at,
       coalesce(p.account_id, (select id from d where d.currency = p.currency)) as account_id
from customer_payments p join customers c on c.id = p.customer_id
union all
select 'supplier', p.id, p.day, -p.amount, p.currency, p.method, 'تسديد إلى ' || s.name, p.created_at,
       coalesce(p.account_id, (select id from d where d.currency = p.currency))
from supplier_payments p join suppliers s on s.id = p.supplier_id
union all
select 'worker', p.id, p.day, -p.amount, p.currency, 'cash',
       case p.kind when 'advance' then 'سلفة: ' else 'راتب: ' end || w.full_name, p.updated_at,
       coalesce(p.account_id, (select id from d where d.currency = p.currency))
from worker_payments p join workers w on w.id = p.worker_id
where p.kind in ('advance', 'salary')
union all
select 'expense', e.id, e.day, -e.amount, e.currency, e.method, e.category || coalesce(': ' || e.note, ''), e.created_at,
       coalesce(e.account_id, (select id from d where d.currency = e.currency))
from expenses e
union all
select 'entry', x.id, x.day, x.amount, x.currency, 'cash',
       case x.kind when 'opening' then 'رصيد افتتاحي' when 'deposit' then 'إيداع' when 'withdraw' then 'سحب'
                   when 'transfer' then 'تحويل' else 'تصريف عملة' end || coalesce(': ' || x.note, ''), x.created_at,
       coalesce(x.account_id, (select id from d where d.currency = x.currency))
from cash_entries x
union all
select 'build', b.id, b.day, -b.amount, b.currency, b.method, 'بناء: ' || p.name || ' · ' || b.description, b.created_at,
       coalesce(b.account_id, (select id from d where d.currency = b.currency))
from build_entries b join build_projects p on p.id = b.project_id;

-- =====================================================================
-- الصلاحيات والسجل
-- =====================================================================
alter table assets enable row level security;
alter table stores enable row level security;
alter table material_requests enable row level security;
alter table material_request_lines enable row level security;
alter table build_projects enable row level security;
alter table build_entries enable row level security;

drop policy if exists build_projects_all on build_projects;
create policy build_projects_all on build_projects for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
drop policy if exists build_entries_all on build_entries;
create policy build_entries_all on build_entries for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));

drop policy if exists assets_read on assets;
create policy assets_read on assets for select using (current_role_name() is not null);
drop policy if exists assets_write on assets;
create policy assets_write on assets for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
drop policy if exists stores_read on stores;
create policy stores_read on stores for select using (current_role_name() is not null);
drop policy if exists stores_write on stores;
create policy stores_write on stores for all using (has_role('manager', 'storekeeper')) with check (has_role('manager', 'storekeeper'));

-- الكل يشوف الطلبات ويطلب. التعديل لأمين المخزن والمدير، وصاحب الطلب يكدر يلغيه أو يحذفه ما دام بالانتظار
drop policy if exists matreq_read on material_requests;
create policy matreq_read on material_requests for select using (current_role_name() is not null);
drop policy if exists matreq_insert on material_requests;
create policy matreq_insert on material_requests for insert with check (current_role_name() is not null and status = 'pending');
drop policy if exists matreq_update on material_requests;
create policy matreq_update on material_requests for update
  using (has_role('manager', 'storekeeper') or (created_by = auth.uid() and status = 'pending'))
  with check (has_role('manager', 'storekeeper') or (created_by = auth.uid() and status in ('pending', 'cancelled')));
drop policy if exists matreq_delete on material_requests;
create policy matreq_delete on material_requests for delete
  using (has_role('manager', 'storekeeper') or (created_by = auth.uid() and status = 'pending'));
drop policy if exists matreq_lines_read on material_request_lines;
create policy matreq_lines_read on material_request_lines for select using (current_role_name() is not null);
drop policy if exists matreq_lines_write on material_request_lines;
create policy matreq_lines_write on material_request_lines for all
  using (has_role('manager', 'storekeeper') or exists (select 1 from material_requests r where r.id = request_id and r.created_by = auth.uid() and r.status = 'pending'))
  with check (has_role('manager', 'storekeeper') or exists (select 1 from material_requests r where r.id = request_id and r.created_by = auth.uid() and r.status = 'pending'));

grant select, insert, update, delete on assets, stores, material_requests, material_request_lines, build_projects, build_entries to authenticated;
grant select on asset_depreciation_monthly, asset_values, monthly_pnl, build_totals, cash_ledger, account_balances to authenticated;
grant usage, select on sequence asset_code, matreq_no, build_no to authenticated;
grant execute on function approve_material_request(uuid, jsonb, text) to authenticated;

drop trigger if exists assets_audit on assets;
create trigger assets_audit after insert or update or delete on assets for each row execute function audit();
drop trigger if exists stores_audit on stores;
create trigger stores_audit after insert or update or delete on stores for each row execute function audit();
drop trigger if exists build_projects_audit on build_projects;
create trigger build_projects_audit after insert or update or delete on build_projects for each row execute function audit();
drop trigger if exists build_entries_audit on build_entries;
create trigger build_entries_audit after insert or update or delete on build_entries for each row execute function audit();
drop trigger if exists material_requests_audit on material_requests;
create trigger material_requests_audit after insert or update or delete on material_requests for each row execute function audit();
