-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- الأصول الثابتة، المخزنين (مخزن المعمل والمواد الاستهلاكية)، وطلب المواد بموافقة أمين المخزن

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

create or replace view asset_values with (security_invoker = true) as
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
  kind text not null default 'main' check (kind in ('main', 'consumable')),
  is_default boolean not null default false,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);
create unique index if not exists stores_default on stores (is_default) where is_default;
insert into stores (name, kind, is_default)
select 'مخزن المعمل', 'main', true where not exists (select 1 from stores where kind = 'main');
insert into stores (name, kind)
select 'مخزن المواد الاستهلاكية', 'consumable' where not exists (select 1 from stores where kind = 'consumable');

alter table materials add column if not exists store_id uuid references stores (id) on delete restrict;
update materials set store_id = (select id from stores where is_default) where store_id is null;
alter table stock_vouchers add column if not exists store_id uuid references stores (id) on delete set null;

-- المادة بدون مخزن تروح لمخزن المعمل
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
-- الصلاحيات والسجل
-- =====================================================================
alter table assets enable row level security;
alter table stores enable row level security;
alter table material_requests enable row level security;
alter table material_request_lines enable row level security;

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

grant select, insert, update, delete on assets, stores, material_requests, material_request_lines to authenticated;
grant select on asset_depreciation_monthly, asset_values, monthly_pnl to authenticated;
grant usage, select on sequence asset_code, matreq_no to authenticated;
grant execute on function approve_material_request(uuid, jsonb, text) to authenticated;

drop trigger if exists assets_audit on assets;
create trigger assets_audit after insert or update or delete on assets for each row execute function audit();
drop trigger if exists stores_audit on stores;
create trigger stores_audit after insert or update or delete on stores for each row execute function audit();
drop trigger if exists material_requests_audit on material_requests;
create trigger material_requests_audit after insert or update or delete on material_requests for each row execute function audit();
