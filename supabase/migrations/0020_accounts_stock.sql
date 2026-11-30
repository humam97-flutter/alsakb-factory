-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- أساسيات الحسابات والمخزن:
--   الصناديق والحسابات المصرفية، الصكوك، الإشعار الدائن
--   رمز المادة، سندات الصرف والاستلام والإرجاع، الجرد الكامل

-- =====================================================================
-- الحسابات
-- =====================================================================

-- ---------- الصناديق والحسابات المصرفية ----------
create table if not exists money_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'cash' check (kind in ('cash', 'bank')),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  bank text,
  account_no text,
  is_default boolean not null default false,  -- الصندوق الرئيسي لكل عملة: الحركات القديمة وبدون حساب تروح له
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create unique index if not exists money_accounts_default on money_accounts (currency) where is_default;

insert into money_accounts (name, kind, currency, is_default)
select 'الصندوق الرئيسي (دينار)', 'cash', 'IQD', true
where not exists (select 1 from money_accounts where currency = 'IQD' and is_default);
insert into money_accounts (name, kind, currency, is_default)
select 'الصندوق الرئيسي (دولار)', 'cash', 'USD', true
where not exists (select 1 from money_accounts where currency = 'USD' and is_default);

alter table customer_payments add column if not exists account_id uuid references money_accounts (id) on delete restrict;
alter table supplier_payments add column if not exists account_id uuid references money_accounts (id) on delete restrict;
alter table worker_payments add column if not exists account_id uuid references money_accounts (id) on delete restrict;
alter table expenses add column if not exists account_id uuid references money_accounts (id) on delete restrict;
alter table cash_entries add column if not exists account_id uuid references money_accounts (id) on delete restrict;

-- التحويل بين الصناديق والمصارف ينسجل حركتين مربوطة مثل التصريف
alter table cash_entries drop constraint if exists cash_entries_kind_check;
alter table cash_entries add constraint cash_entries_kind_check check (kind in ('opening', 'deposit', 'withdraw', 'exchange', 'transfer'));

-- عملة الحركة لازم تطابق عملة الحساب
create or replace function check_account_currency() returns trigger language plpgsql set search_path = public as $$
declare
  c text;
begin
  if new.account_id is not null then
    select currency into c from money_accounts where id = new.account_id;
    if c is distinct from new.currency then
      raise exception 'عملة الحساب (%) ما تطابق عملة الحركة (%)', c, new.currency using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['customer_payments', 'supplier_payments', 'worker_payments', 'expenses', 'cash_entries'] loop
    execute format('drop trigger if exists %I_account on %I', t, t);
    execute format('create trigger %I_account before insert or update on %I for each row execute function check_account_currency()', t, t);
  end loop;
end $$;

-- دفتر الصندوق: نفس السابق، ويا الحساب (الفارغ = الصندوق الرئيسي لعملته)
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
from cash_entries x;

create or replace view account_balances with (security_invoker = true) as
select a.id, a.name, a.kind, a.currency, a.bank, a.account_no, a.is_default, a.active,
       coalesce(sum(l.amount), 0) as balance
from money_accounts a left join cash_ledger l on l.account_id = a.id
group by a.id;

-- ---------- الصكوك ----------
-- الصك الوارد ما يقلل دين الزبون إلا لما ينصرف (يتحول لقبض). الصادر نفس الشي ويا المورد
create table if not exists cheques (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in', 'out')),
  no text not null,
  bank text,
  amount numeric(16, 2) not null check (amount > 0),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  issue_day date not null default current_date,
  due_date date not null,
  status text not null default 'pending' check (status in ('pending', 'deposited', 'cleared', 'bounced', 'cancelled')),
  customer_id uuid references customers (id) on delete restrict,
  supplier_id uuid references suppliers (id) on delete restrict,
  party text,
  invoice_id uuid references invoices (id) on delete set null,
  purchase_invoice_id uuid references purchase_invoices (id) on delete set null,
  account_id uuid references money_accounts (id) on delete restrict,
  customer_payment_id uuid references customer_payments (id) on delete set null,
  supplier_payment_id uuid references supplier_payments (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  check (direction = 'in' or customer_id is null),
  check (direction = 'out' or supplier_id is null)
);
create index if not exists cheques_due on cheques (due_date) where status in ('pending', 'deposited');

-- ---------- الإشعار الدائن (خصم أو مرتجع بعد الفاتورة) ----------
create sequence if not exists credit_no start 1;
create table if not exists credit_notes (
  id uuid primary key default gen_random_uuid(),
  no int not null unique default nextval('credit_no'),
  customer_id uuid not null references customers (id) on delete restrict,
  invoice_id uuid references invoices (id) on delete set null,
  day date not null default current_date,
  amount numeric(16, 2) not null check (amount > 0),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  reason text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create index if not exists credit_notes_customer on credit_notes (customer_id);

-- رصيد الفاتورة والزبون ينقص بالإشعار الدائن
create or replace view invoice_totals with (security_invoker = true) as
select i.id as invoice_id, i.customer_id, i.currency, i.cancelled,
  coalesce(l.subtotal, 0) as subtotal,
  coalesce(l.subtotal, 0) - i.discount as total,
  coalesce(p.paid, 0) as paid,
  case when i.cancelled then 0 else coalesce(l.subtotal, 0) - i.discount - coalesce(p.paid, 0) - coalesce(cn.credited, 0) end as balance,
  coalesce(cn.credited, 0) as credited
from invoices i
left join lateral (select sum(qty * unit_price) as subtotal from invoice_lines where invoice_id = i.id) l on true
left join lateral (select sum(amount) as paid from customer_payments where invoice_id = i.id) p on true
left join lateral (select sum(amount) as credited from credit_notes where invoice_id = i.id) cn on true;

create or replace view customer_balances with (security_invoker = true) as
with x as (
  select customer_id, currency, total as invoiced, 0::numeric as paid, 0::numeric as credited from invoice_totals where not cancelled
  union all
  select customer_id, currency, 0, amount, 0 from customer_payments
  union all
  select customer_id, currency, 0, 0, amount from credit_notes
)
select customer_id, currency,
  sum(invoiced) as invoiced, sum(paid) as paid,
  sum(invoiced) - sum(paid) - sum(credited) as balance,
  sum(credited) as credited
from x group by customer_id, currency;

-- التقرير الشهري: الإشعار الدائن ينقص الإيراد
create or replace view monthly_pnl with (security_invoker = true) as
with m as (
  select date_trunc('month', i.day)::date as month, i.currency, sum(t.total) as revenue, 0::numeric as materials, 0::numeric as wages,
         0::numeric as expenses, 0::numeric as maintenance, 0::numeric as services
  from invoices i join invoice_totals t on t.invoice_id = i.id where not i.cancelled group by 1, 2
  union all
  select date_trunc('month', day)::date, currency, -sum(amount), 0, 0, 0, 0, 0 from credit_notes group by 1, 2
  union all
  select date_trunc('month', s.day)::date, mt.currency, 0, sum(s.qty * s.unit_price), 0, 0, 0, 0
  from stock_moves s join materials mt on mt.id = s.material_id where s.kind = 'issue' and s.maintenance_id is null group by 1, 2
  union all
  select month, currency, 0, 0, sum(earned + bonus - deduction), 0, 0, 0 from monthly_payroll group by 1, 2
  union all
  select date_trunc('month', day)::date, currency, 0, 0, 0, sum(amount), 0, 0 from expenses group by 1, 2
  union all
  select date_trunc('month', day)::date, 'IQD', 0, 0, 0, 0, sum(cost_total), 0 from maintenance_costs group by 1, 2
  union all
  select date_trunc('month', i.day)::date, i.currency, 0, 0, 0, 0, 0, sum(l.qty * l.unit_price)
  from purchase_lines l join purchase_invoices i on i.id = l.invoice_id where l.material_id is null group by 1, 2
)
select month, currency,
  sum(revenue) as revenue, sum(materials) as materials, sum(wages) as wages,
  sum(expenses) as expenses, sum(maintenance) as maintenance, sum(services) as services,
  sum(revenue) - sum(materials) - sum(wages) - sum(expenses) - sum(maintenance) - sum(services) as profit
from m group by month, currency;

-- =====================================================================
-- المخزن
-- =====================================================================

-- ---------- رمز المادة ----------
create sequence if not exists material_code start 1;
alter table materials add column if not exists code text;
update materials set code = 'M-' || lpad(nextval('material_code')::text, 4, '0') where code is null;
alter table materials alter column code set default 'M-' || lpad(nextval('material_code')::text, 4, '0');
create unique index if not exists materials_code on materials (code);

-- ---------- السندات: صرف، استلام، إرجاع من الورشة، جرد ----------
create sequence if not exists voucher_no start 1;
create table if not exists stock_vouchers (
  id uuid primary key default gen_random_uuid(),
  no int not null unique default nextval('voucher_no'),
  kind text not null check (kind in ('issue', 'receive', 'return', 'count')),
  day date not null default current_date,
  order_id uuid references work_orders (id) on delete set null,
  supplier_id uuid references suppliers (id) on delete set null,
  person text,   -- المستلم أو المسلّم
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
alter table stock_moves add column if not exists voucher_id uuid references stock_vouchers (id) on delete cascade;
create index if not exists stock_moves_voucher on stock_moves (voucher_id);
create index if not exists stock_moves_material on stock_moves (material_id, day);

-- الإرجاع من الورشة = صرف بكمية سالبة، حتى ترجع الكمية للمخزن وتنقص كلفة أمر العمل تلقائياً
do $$
declare
  c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'stock_moves'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%qty > %' and conname <> 'stock_moves_qty_sign'
  loop
    execute format('alter table stock_moves drop constraint %I', c.conname);
  end loop;
end $$;
alter table stock_moves drop constraint if exists stock_moves_qty_sign;
alter table stock_moves add constraint stock_moves_qty_sign
  check (kind = 'adjust' or qty > 0 or (kind = 'issue' and voucher_id is not null));

-- ينشئ سند بكل بنوده مرة وحدة. p_lines = [{material_id, qty, unit_price?}]
-- الجرد: qty = الرصيد الفعلي بعد العد، والسند يسجل الفرق بس
create or replace function create_stock_voucher(
  p_kind text, p_day date, p_order uuid, p_supplier uuid, p_person text, p_note text, p_lines jsonb
) returns uuid language plpgsql set search_path = public as $$
declare
  v uuid;
  l jsonb;
  m materials;
  q numeric;
  n int := 0;
begin
  if not has_role('manager', 'storekeeper') then
    raise exception 'ليس لديك صلاحية' using errcode = '42501';
  end if;
  if p_kind not in ('issue', 'receive', 'return', 'count') then raise exception 'نوع سند غير معروف'; end if;
  insert into stock_vouchers (kind, day, order_id, supplier_id, person, note)
  values (p_kind, coalesce(p_day, current_date),
          case when p_kind in ('issue', 'return') then p_order end,
          case when p_kind = 'receive' then p_supplier end, p_person, p_note)
  returning id into v;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select * into m from materials where id = (l->>'material_id')::uuid for update;
    if m.id is null then raise exception 'مادة غير موجودة'; end if;
    q := (l->>'qty')::numeric;
    if q is null or (p_kind <> 'count' and q <= 0) or (p_kind = 'count' and q < 0) then
      raise exception 'كمية غير صحيحة للمادة %', m.name;
    end if;
    if p_kind = 'issue' and q > m.qty then
      raise exception 'الرصيد ما يكفي: % (الموجود %، المطلوب %)', m.name, m.qty, q;
    end if;
    if p_kind = 'count' then
      q := q - m.qty;
      continue when q = 0;
    end if;
    insert into stock_moves (material_id, kind, qty, unit_price, order_id, day, note, voucher_id)
    values (m.id,
            case p_kind when 'receive' then 'receive' when 'count' then 'adjust' else 'issue' end::move_kind,
            case when p_kind = 'return' then -q else q end,
            case when p_kind = 'receive' then coalesce(nullif(l->>'unit_price', '')::numeric, m.unit_price) else m.unit_price end,
            case when p_kind in ('issue', 'return') then p_order end,
            coalesce(p_day, current_date), p_note, v);
    n := n + 1;
  end loop;
  if n = 0 and p_kind <> 'count' then raise exception 'السند فارغ'; end if;
  return v;
end $$;

-- =====================================================================
-- الصلاحيات والسجل
-- =====================================================================
alter table money_accounts enable row level security;
alter table cheques enable row level security;
alter table credit_notes enable row level security;
alter table stock_vouchers enable row level security;

drop policy if exists money_accounts_read on money_accounts;
create policy money_accounts_read on money_accounts for select using (has_role('manager', 'accountant'));
drop policy if exists money_accounts_write on money_accounts;
create policy money_accounts_write on money_accounts for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
drop policy if exists cheques_all on cheques;
create policy cheques_all on cheques for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
drop policy if exists credit_notes_all on credit_notes;
create policy credit_notes_all on credit_notes for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
drop policy if exists vouchers_read on stock_vouchers;
create policy vouchers_read on stock_vouchers for select using (current_role_name() is not null);
drop policy if exists vouchers_write on stock_vouchers;
create policy vouchers_write on stock_vouchers for all using (has_role('manager', 'storekeeper')) with check (has_role('manager', 'storekeeper'));

grant select, insert, update, delete on money_accounts, cheques, credit_notes, stock_vouchers to authenticated;
grant select on account_balances, cash_ledger, invoice_totals, customer_balances, monthly_pnl to authenticated;
grant usage, select on sequence credit_no, voucher_no, material_code to authenticated;
grant execute on function create_stock_voucher(text, date, uuid, uuid, text, text, jsonb) to authenticated;

drop trigger if exists money_accounts_audit on money_accounts;
create trigger money_accounts_audit after insert or update or delete on money_accounts for each row execute function audit();
drop trigger if exists cheques_audit on cheques;
create trigger cheques_audit after insert or update or delete on cheques for each row execute function audit();
drop trigger if exists credit_notes_audit on credit_notes;
create trigger credit_notes_audit after insert or update or delete on credit_notes for each row execute function audit();
drop trigger if exists stock_vouchers_audit on stock_vouchers;
create trigger stock_vouchers_audit after insert or update or delete on stock_vouchers for each row execute function audit();
