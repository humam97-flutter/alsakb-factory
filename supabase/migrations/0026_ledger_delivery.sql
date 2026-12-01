-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- 1) إعادة الطلب للمخزن   2) وصولات التسليم   3) سعر الدولار اليومي
-- 4) استقطاعات الزباين (ضريبة، تأمينات محجوزة) والضمان الاجتماعي
-- 5) دليل الحسابات والقيود المزدوجة: تنولد وحدها من كل حركة بالبرنامج، ويا قيود يدوية

-- =====================================================================
-- 1) إعادة الطلب: كمية الطلب لكل مادة
-- =====================================================================
alter table materials add column if not exists reorder_qty numeric(14, 3) check (reorder_qty is null or reorder_qty > 0);

-- =====================================================================
-- 2) وصولات التسليم للزبون
-- =====================================================================
create sequence if not exists delivery_no start 1;
create table if not exists delivery_notes (
  id uuid primary key default gen_random_uuid(),
  no int not null unique default nextval('delivery_no'),
  day date not null default current_date,
  order_id uuid references work_orders (id) on delete set null,
  customer_id uuid references customers (id) on delete set null,
  invoice_id uuid references invoices (id) on delete set null,
  project_id uuid references projects (id) on delete set null,
  receiver text,           -- اسم المستلم
  receiver_phone text,
  vehicle text,            -- رقم السيارة
  driver text,
  site text,               -- مكان التسليم
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create index if not exists delivery_notes_order on delivery_notes (order_id);
create index if not exists delivery_notes_customer on delivery_notes (customer_id);

create table if not exists delivery_lines (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references delivery_notes (id) on delete cascade,
  position int not null default 0,
  description text not null,
  qty numeric(14, 3) not null check (qty > 0),
  unit text,
  weight_kg numeric(14, 2)
);
create index if not exists delivery_lines_note on delivery_lines (note_id);

alter table delivery_notes enable row level security;
alter table delivery_lines enable row level security;
drop policy if exists delivery_notes_read on delivery_notes;
create policy delivery_notes_read on delivery_notes for select using (current_role_name() is not null);
drop policy if exists delivery_notes_write on delivery_notes;
create policy delivery_notes_write on delivery_notes for all
  using (has_role('manager', 'production', 'storekeeper', 'accountant')) with check (has_role('manager', 'production', 'storekeeper', 'accountant'));
drop policy if exists delivery_lines_read on delivery_lines;
create policy delivery_lines_read on delivery_lines for select using (current_role_name() is not null);
drop policy if exists delivery_lines_write on delivery_lines;
create policy delivery_lines_write on delivery_lines for all
  using (has_role('manager', 'production', 'storekeeper', 'accountant')) with check (has_role('manager', 'production', 'storekeeper', 'accountant'));
grant select, insert, update, delete on delivery_notes, delivery_lines to authenticated;
grant usage, select on sequence delivery_no to authenticated;

-- =====================================================================
-- 3) سعر الدولار اليومي: كل حركة بالدولار تتحول للدينار بسعر يومها
-- =====================================================================
create table if not exists usd_rates (
  day date primary key,
  rate numeric(12, 2) not null check (rate > 0),
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
-- أول سعر: سعر الإعدادات الحالي، من أقدم حركة بالبرنامج
insert into usd_rates (day, rate, note)
select coalesce(least((select min(day) from invoices), (select min(day) from customer_payments), (select min(day) from cash_entries),
                      (select min(day) from purchase_invoices), (select min(day) from expenses)), current_date),
       coalesce((select usd_rate from settings where id = 1), 1500), 'السعر الأولي من الإعدادات'
where not exists (select 1 from usd_rates);

-- سعر يوم معين: آخر سعر قبله، وإذا ماكو فأول سعر، وإذا ماكو فسعر الإعدادات
create or replace function usd_rate_on(p_day date) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(
    (select rate from usd_rates where day <= p_day order by day desc limit 1),
    (select rate from usd_rates order by day limit 1),
    (select usd_rate from settings where id = 1),
    1500)
$$;

-- تغيير السعر بالإعدادات ينسجل سعر اليوم
create or replace function settings_rate_history() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.usd_rate is distinct from old.usd_rate then
    insert into usd_rates (day, rate, note) values ((now() at time zone 'Asia/Baghdad')::date, new.usd_rate, 'من الإعدادات')
    on conflict (day) do update set rate = excluded.rate;
  end if;
  return new;
end $$;
drop trigger if exists settings_rate on settings;
create trigger settings_rate after update on settings for each row execute function settings_rate_history();

alter table usd_rates enable row level security;
drop policy if exists usd_rates_read on usd_rates;
create policy usd_rates_read on usd_rates for select using (current_role_name() is not null);
drop policy if exists usd_rates_write on usd_rates;
create policy usd_rates_write on usd_rates for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
grant select, insert, update, delete on usd_rates to authenticated;
grant execute on function usd_rate_on(date) to authenticated;

-- =====================================================================
-- 4أ) استقطاعات الزباين: الدوائر تستقطع ضريبة وتأمينات من الدفعة
-- القبض + الاستقطاعات = اللي ينطرح من دين الزبون. التأمينات ترجع بعدين (إطلاق)
-- =====================================================================
create table if not exists payment_deductions (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid references customer_payments (id) on delete cascade,
  customer_id uuid not null references customers (id) on delete restrict,
  invoice_id uuid references invoices (id) on delete set null,
  day date not null default current_date,
  kind text not null check (kind in ('tax', 'retention', 'other')),
  amount numeric(16, 2) not null check (amount > 0),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  pct numeric(6, 3),
  released_on date,                 -- يوم إطلاق التأمينات
  release_account_id uuid references money_accounts (id) on delete restrict,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  check (kind = 'retention' or released_on is null)
);
create index if not exists payment_deductions_customer on payment_deductions (customer_id);
create index if not exists payment_deductions_payment on payment_deductions (payment_id);

alter table settings add column if not exists tax_withhold_pct numeric(6, 3) not null default 3;   -- ضريبة الدخل المستقطعة على العقود
alter table settings add column if not exists retention_pct numeric(6, 3) not null default 5;      -- التأمينات المحجوزة
alter table settings add column if not exists ss_employee_pct numeric(6, 3) not null default 5;    -- حصة العامل من الضمان
alter table settings add column if not exists ss_employer_pct numeric(6, 3) not null default 12;   -- حصة المعمل من الضمان

-- رصيد الفاتورة: الاستقطاع ينحسب مدفوع. نفس أعمدة 0020 ويا عمود جديد بالآخر
create or replace view invoice_totals with (security_invoker = true) as
select i.id as invoice_id, i.customer_id, i.currency, i.cancelled,
  coalesce(l.subtotal, 0) as subtotal,
  coalesce(l.subtotal, 0) - i.discount as total,
  coalesce(p.paid, 0) + coalesce(dd.deducted, 0) as paid,
  case when i.cancelled then 0 else coalesce(l.subtotal, 0) - i.discount - coalesce(p.paid, 0) - coalesce(dd.deducted, 0) - coalesce(cn.credited, 0) end as balance,
  coalesce(cn.credited, 0) as credited,
  coalesce(dd.deducted, 0) as deducted
from invoices i
left join lateral (select sum(qty * unit_price) as subtotal from invoice_lines where invoice_id = i.id) l on true
left join lateral (select sum(amount) as paid from customer_payments where invoice_id = i.id) p on true
left join lateral (select sum(amount) as deducted from payment_deductions where invoice_id = i.id) dd on true
left join lateral (select sum(amount) as credited from credit_notes where invoice_id = i.id) cn on true;

create or replace view customer_balances with (security_invoker = true) as
with x as (
  select customer_id, currency, total as invoiced, 0::numeric as paid, 0::numeric as credited from invoice_totals where not cancelled
  union all
  select customer_id, currency, 0, amount, 0 from customer_payments
  union all
  select customer_id, currency, 0, amount, 0 from payment_deductions
  union all
  select customer_id, currency, 0, 0, amount from credit_notes
)
select customer_id, currency,
  sum(invoiced) as invoiced, sum(paid) as paid,
  sum(invoiced) - sum(paid) - sum(credited) as balance,
  sum(credited) as credited
from x group by customer_id, currency;

-- الاستقطاع على فاتورة أمر عمل ينحسب «مستلم» بالأمر مثل القبض
create or replace function deduction_to_order() returns trigger language plpgsql security definer set search_path = public as $$
declare oid uuid; delta numeric;
begin
  if tg_op = 'INSERT' then
    select order_id into oid from invoices where id = new.invoice_id; delta := new.amount;
  else
    select order_id into oid from invoices where id = old.invoice_id; delta := -old.amount;
  end if;
  if oid is not null then
    update work_order_finance set paid = greatest(0, paid + delta) where order_id = oid;
  end if;
  return null;
end $$;
drop trigger if exists payment_deductions_order on payment_deductions;
create trigger payment_deductions_order after insert or delete on payment_deductions
  for each row execute function deduction_to_order();

drop trigger if exists payment_deductions_account on payment_deductions;
create or replace function check_release_currency() returns trigger language plpgsql set search_path = public as $$
declare c text;
begin
  if new.release_account_id is not null then
    select currency into c from money_accounts where id = new.release_account_id;
    if c is distinct from new.currency then
      raise exception 'عملة الحساب (%) ما تطابق عملة التأمينات (%)', c, new.currency using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger payment_deductions_account before insert or update on payment_deductions for each row execute function check_release_currency();

-- =====================================================================
-- 4ب) الضمان الاجتماعي: حصة العامل تنطرح من راتبه، وحصة المعمل مصروف
-- =====================================================================
alter table worker_wages add column if not exists ss_insured boolean not null default false;
alter table worker_wages add column if not exists ss_base numeric(14, 2);   -- الراتب المضمون شهرياً. فارغ = المستحق الفعلي بالشهر
alter table worker_payments add column if not exists ss boolean not null default false;  -- خصم الضمان (حصة العامل)

create table if not exists ss_lines (
  month date not null,
  worker_id uuid not null references workers (id) on delete cascade,
  base numeric(14, 2) not null,
  employee numeric(14, 2) not null,
  employer numeric(14, 2) not null,
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  primary key (month, worker_id)
);

-- احتساب الضمان لشهر: يمسح القديم ويعيده. حصة العامل تنسجل خصم بآخر يوم بالشهر
create or replace function run_social_security(p_month date) returns int language plpgsql set search_path = public as $$
declare
  m date := date_trunc('month', p_month)::date;
  last_day date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  emp numeric; empr numeric; n int := 0;
  r record;
begin
  if not has_role('manager', 'accountant') then raise exception 'ليس لديك صلاحية' using errcode = '42501'; end if;
  select ss_employee_pct, ss_employer_pct into emp, empr from settings where id = 1;
  delete from worker_payments where ss and day between m and last_day;
  delete from ss_lines where month = m;
  for r in
    select w.id, ww.currency, coalesce(ww.ss_base, p.earned) as base
    from workers w
    join worker_wages ww on ww.worker_id = w.id and ww.ss_insured
    left join monthly_payroll p on p.worker_id = w.id and p.month = m
    where coalesce(ww.ss_base, p.earned, 0) > 0
  loop
    insert into ss_lines (month, worker_id, base, employee, employer, currency)
    values (m, r.id, r.base, round(r.base * emp / 100, 0), round(r.base * empr / 100, 0), r.currency);
    if round(r.base * emp / 100, 0) > 0 then
      insert into worker_payments (worker_id, kind, amount, currency, day, note, ss)
      values (r.id, 'deduction', round(r.base * emp / 100, 0), r.currency, last_day, 'الضمان الاجتماعي (حصة العامل ' || emp || '%)', true);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

alter table ss_lines enable row level security;
drop policy if exists ss_lines_all on ss_lines;
create policy ss_lines_all on ss_lines for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
grant select, insert, update, delete on ss_lines to authenticated;
grant execute on function run_social_security(date) to authenticated;

-- =====================================================================
-- دفتر الصندوق: نفس 0023 ويا إطلاق التأمينات المحجوزة
-- =====================================================================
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
where e.custody_id is null
union all
select 'entry', x.id, x.day, x.amount, x.currency, 'cash',
       case x.kind when 'opening' then 'رصيد افتتاحي' when 'deposit' then 'إيداع' when 'withdraw' then 'سحب'
                   when 'transfer' then 'تحويل' else 'تصريف عملة' end || coalesce(': ' || x.note, ''), x.created_at,
       coalesce(x.account_id, (select id from d where d.currency = x.currency))
from cash_entries x
union all
select 'build', b.id, b.day, -b.amount, b.currency, b.method, 'بناء: ' || p.name || ' · ' || b.description, b.created_at,
       coalesce(b.account_id, (select id from d where d.currency = b.currency))
from build_entries b join build_projects p on p.id = b.project_id
union all
select 'partner', m.id, m.day, case m.kind when 'capital' then m.amount else -m.amount end, m.currency, m.method,
       case m.kind when 'capital' then 'رأس مال من ' else 'سحب: ' end || pt.name || coalesce(' · ' || m.note, ''), m.created_at,
       coalesce(m.account_id, (select id from d where d.currency = m.currency))
from partner_moves m join partners pt on pt.id = m.partner_id
union all
select 'custody', c.id, c.day, -c.amount, c.currency, 'cash', 'عهدة #' || c.no || ': ' || c.person || coalesce(' · ' || c.purpose, ''), c.created_at,
       coalesce(c.account_id, (select id from d where d.currency = c.currency))
from custody c
union all
select 'custody_back', c.id, c.settled_on, c.returned, c.currency, 'cash',
       case when c.returned > 0 then 'رجع من عهدة #' else 'تكملة عهدة #' end || c.no || ': ' || c.person, c.updated_at,
       coalesce(c.account_id, (select id from d where d.currency = c.currency))
from custody c where c.status = 'settled' and c.returned <> 0
union all
select 'count', k.id, k.day, k.diff, k.currency, 'cash',
       case when k.diff > 0 then 'زيادة بجرد الصندوق' else 'نقص بجرد الصندوق' end || coalesce(': ' || k.note, ''), k.created_at,
       coalesce(k.account_id, (select id from d where d.currency = k.currency))
from cash_counts k where k.diff <> 0
union all
select 'retention', r.id, r.released_on, r.amount, r.currency, 'transfer', 'إطلاق تأمينات: ' || c.name || coalesce(' · ' || r.note, ''), r.created_at,
       coalesce(r.release_account_id, (select id from d where d.currency = r.currency))
from payment_deductions r join customers c on c.id = r.customer_id
where r.kind = 'retention' and r.released_on is not null;

-- =====================================================================
-- 5) دليل الحسابات (على طريقة النظام المحاسبي الموحد العراقي)
-- 1 الموجودات، 2 المطلوبات وحقوق الملكية، 3 المصروفات، 4 الإيرادات
-- =====================================================================
create table if not exists gl_accounts (
  code text primary key check (code ~ '^[1-4][0-9]*$'),
  name text not null,
  kind text not null check (kind in ('asset', 'liability', 'equity', 'expense', 'revenue')),
  parent text references gl_accounts (code) on delete restrict,
  system boolean not null default false,   -- تستخدمه القيود التلقائية، ما ينحذف
  monetary boolean not null default false, -- رصيده بالدولار يتعدل بفرق سعر الصرف
  active boolean not null default true,
  notes text
);

insert into gl_accounts (code, name, kind, parent, system, monetary) values
  ('1', 'الموجودات', 'asset', null, true, false),
  ('2', 'المطلوبات وحقوق الملكية', 'liability', null, true, false),
  ('3', 'المصروفات', 'expense', null, true, false),
  ('4', 'الإيرادات', 'revenue', null, true, false)
on conflict (code) do nothing;

insert into gl_accounts (code, name, kind, parent, system, monetary) values
  ('111', 'الأصول الثابتة (بالكلفة)', 'asset', '1', true, false),
  ('112', 'مجمع اندثار الأصول', 'asset', '1', true, false),
  ('121', 'بناء تحت التنفيذ', 'asset', '1', true, false),
  ('131', 'مخزون المواد', 'asset', '1', true, false),
  ('161', 'الزبائن (المدينون)', 'asset', '1', true, true),
  ('163', 'العهد النقدية', 'asset', '1', true, true),
  ('166', 'ضريبة مستقطعة من الزبائن', 'asset', '1', true, true),
  ('167', 'تأمينات محجوزة لدى الزبائن', 'asset', '1', true, true),
  ('169', 'مدينون آخرون', 'asset', '1', true, true),
  ('181', 'النقد بالصناديق والمصارف', 'asset', '1', true, true),
  ('182', 'تحويلات بين الحسابات (وسيط)', 'asset', '1', true, true),
  ('183', 'تصريف العملة (وسيط)', 'asset', '1', true, false),
  ('211', 'رأس مال الشركاء', 'equity', '2', true, false),
  ('212', 'سحوبات الشركاء', 'equity', '2', true, false),
  ('221', 'الأرباح المتراكمة', 'equity', '2', true, false),
  ('231', 'أرصدة افتتاحية وتسويات', 'equity', '2', true, false),
  ('261', 'الموردون (الدائنون)', 'liability', '2', true, true),
  ('262', 'رواتب العمال (المستحق ناقص السلف)', 'liability', '2', true, true),
  ('263', 'الضمان الاجتماعي المستحق', 'liability', '2', true, true),
  ('269', 'دائنون آخرون', 'liability', '2', true, true),
  ('31', 'الرواتب والأجور', 'expense', '3', true, false),
  ('32', 'المواد والمشتريات المباشرة للأوامر', 'expense', '3', true, false),
  ('33', 'الصيانة وقطع الغيار', 'expense', '3', true, false),
  ('34', 'المصاريف العامة', 'expense', '3', true, false),
  ('35', 'الخدمات المشتراة', 'expense', '3', true, false),
  ('36', 'الاندثار', 'expense', '3', true, false),
  ('37', 'نواقص الجرد والشطب', 'expense', '3', true, false),
  ('38', 'فروقات أسعار الصرف', 'expense', '3', true, false),
  ('39', 'حصة المعمل من الضمان الاجتماعي', 'expense', '3', true, false),
  ('41', 'المبيعات', 'revenue', '4', true, false),
  ('42', 'الخصومات والمرتجعات (إشعارات دائنة)', 'revenue', '4', true, false),
  ('43', 'إيرادات أخرى وزيادات الجرد', 'revenue', '4', true, false),
  ('44', 'خصم مكتسب من الموردين', 'revenue', '4', true, false)
on conflict (code) do nothing;

-- ---------- القيود اليدوية ----------
create sequence if not exists journal_no start 1;
create table if not exists journal_entries (
  id uuid primary key default gen_random_uuid(),
  no int not null unique default nextval('journal_no'),
  day date not null default current_date,
  memo text not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create table if not exists journal_lines (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references journal_entries (id) on delete cascade,
  position int not null default 0,
  account text not null references gl_accounts (code) on delete restrict,
  party text,
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  debit numeric(16, 2) not null default 0 check (debit >= 0),
  credit numeric(16, 2) not null default 0 check (credit >= 0),
  note text,
  check ((debit > 0) <> (credit > 0))
);
create index if not exists journal_lines_entry on journal_lines (entry_id);

-- القيد لازم يتوازن بكل عملة. يتفحص بآخر المعاملة حتى البنود تنضاف وحدة وحدة
create or replace function check_journal_balance() returns trigger language plpgsql set search_path = public as $$
declare
  eid uuid := coalesce(new.entry_id, old.entry_id);
  bad text;
begin
  if not exists (select 1 from journal_entries where id = eid) then return null; end if;
  select string_agg(currency || ': ' || (sum_d - sum_c), '، ') into bad
  from (select currency, sum(debit) as sum_d, sum(credit) as sum_c from journal_lines where entry_id = eid group by currency) s
  where sum_d <> sum_c;
  if bad is not null then
    raise exception 'القيد مو متوازن (المدين لازم يساوي الدائن بكل عملة): %', bad using errcode = '23514';
  end if;
  return null;
end $$;
drop trigger if exists journal_lines_balance on journal_lines;
create constraint trigger journal_lines_balance after insert or update or delete on journal_lines
  deferrable initially deferred for each row execute function check_journal_balance();

-- القيد كله بخطوة وحدة: الرأس والبنود
create or replace function post_journal(p_day date, p_memo text, p_lines jsonb) returns uuid language plpgsql set search_path = public as $$
declare
  eid uuid;
  l jsonb;
  i int := 0;
  hdr text;
begin
  if not has_role('manager', 'accountant') then raise exception 'ليس لديك صلاحية' using errcode = '42501'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]')) < 2 then raise exception 'القيد يحتاج بندين على الأقل'; end if;
  insert into journal_entries (day, memo) values (coalesce(p_day, current_date), p_memo) returning id into eid;
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    select code into hdr from gl_accounts where code = l->>'account' and (parent is null or not active);
    if hdr is not null then raise exception 'الحساب % رئيسي أو موقوف، اختر حساب فرعي', hdr; end if;
    insert into journal_lines (entry_id, position, account, party, currency, debit, credit, note)
    values (eid, i, l->>'account', nullif(l->>'party', ''), coalesce(nullif(l->>'currency', ''), 'IQD'),
            coalesce(nullif(l->>'debit', '')::numeric, 0), coalesce(nullif(l->>'credit', '')::numeric, 0), nullif(l->>'note', ''));
  end loop;
  return eid;
end $$;

-- ---------- كل القيود: التلقائية من حركات البرنامج + اليدوية ----------
-- amount موجب = مدين، سالب = دائن، بعملة الحركة. rate = دينار لكل وحدة
create or replace view gl_lines with (security_invoker = true) as
with d as (select currency, id from money_accounts where is_default),
x as (
  -- فواتير البيع: الزبون مدين، المبيعات دائن
  select i.day, 'invoice'::text as src, i.id as src_id, 'فاتورة #' || i.no as ref, c.name as memo,
         '161'::text as account, i.customer_id as party_id, c.name as party, i.currency, t.total as amount, null::numeric as rate_fix
  from invoices i join invoice_totals t on t.invoice_id = i.id join customers c on c.id = i.customer_id
  where not i.cancelled and t.total <> 0
  union all
  select i.day, 'invoice', i.id, 'فاتورة #' || i.no, c.name, '41', null, null, i.currency, -t.total, null
  from invoices i join invoice_totals t on t.invoice_id = i.id join customers c on c.id = i.customer_id
  where not i.cancelled and t.total <> 0
  -- الإشعار الدائن
  union all
  select n.day, 'credit', n.id, 'إشعار دائن #' || n.no, n.reason, '42', null, null, n.currency, n.amount, null
  from credit_notes n
  union all
  select n.day, 'credit', n.id, 'إشعار دائن #' || n.no, n.reason, '161', n.customer_id, c.name, n.currency, -n.amount, null
  from credit_notes n join customers c on c.id = n.customer_id
  -- القبض
  union all
  select p.day, 'receipt', p.id, 'قبض', 'قبض من ' || c.name, '181',
         coalesce(p.account_id, (select id from d where d.currency = p.currency)), a.name, p.currency, p.amount, null
  from customer_payments p join customers c on c.id = p.customer_id
  left join money_accounts a on a.id = coalesce(p.account_id, (select id from d where d.currency = p.currency))
  union all
  select p.day, 'receipt', p.id, 'قبض', 'قبض من ' || c.name, '161', p.customer_id, c.name, p.currency, -p.amount, null
  from customer_payments p join customers c on c.id = p.customer_id
  -- استقطاعات الزباين
  union all
  select r.day, 'deduction', r.id, case r.kind when 'tax' then 'ضريبة مستقطعة' when 'retention' then 'تأمينات محجوزة' else 'استقطاع' end,
         c.name || coalesce(' · ' || r.note, ''),
         case r.kind when 'tax' then '166' when 'retention' then '167' else '34' end,
         case when r.kind = 'other' then null else r.customer_id end, case when r.kind = 'other' then 'استقطاعات الزباين' else c.name end,
         r.currency, r.amount, null
  from payment_deductions r join customers c on c.id = r.customer_id
  union all
  select r.day, 'deduction', r.id, case r.kind when 'tax' then 'ضريبة مستقطعة' when 'retention' then 'تأمينات محجوزة' else 'استقطاع' end,
         c.name || coalesce(' · ' || r.note, ''), '161', r.customer_id, c.name, r.currency, -r.amount, null
  from payment_deductions r join customers c on c.id = r.customer_id
  -- إطلاق التأمينات
  union all
  select r.released_on, 'release', r.id, 'إطلاق تأمينات', c.name, '181',
         coalesce(r.release_account_id, (select id from d where d.currency = r.currency)), a.name, r.currency, r.amount, null
  from payment_deductions r join customers c on c.id = r.customer_id
  left join money_accounts a on a.id = coalesce(r.release_account_id, (select id from d where d.currency = r.currency))
  where r.kind = 'retention' and r.released_on is not null
  union all
  select r.released_on, 'release', r.id, 'إطلاق تأمينات', c.name, '167', r.customer_id, c.name, r.currency, -r.amount, null
  from payment_deductions r join customers c on c.id = r.customer_id
  where r.kind = 'retention' and r.released_on is not null
  -- فواتير الشراء: كل بند لحسابه، والمورد دائن بالصافي، والخصم إيراد
  union all
  select i.day, 'purchase', i.id, 'فاتورة شراء #' || i.no, s.name || coalesce(' · ' || i.supplier_ref, ''),
         case when l.asset_id is not null then '111' when l.material_id is not null then '131' when i.kind = 'order' then '32' else '35' end,
         null, null, i.currency, sum(l.qty * l.unit_price), null
  from purchase_invoices i join purchase_lines l on l.invoice_id = i.id join suppliers s on s.id = i.supplier_id
  group by i.id, s.name, 6
  having sum(l.qty * l.unit_price) <> 0
  union all
  select i.day, 'purchase', i.id, 'فاتورة شراء #' || i.no, s.name || coalesce(' · ' || i.supplier_ref, ''), '261', i.supplier_id, s.name, i.currency, -t.total, null
  from purchase_invoices i join purchase_totals t on t.invoice_id = i.id join suppliers s on s.id = i.supplier_id
  where t.total <> 0
  union all
  select i.day, 'purchase', i.id, 'فاتورة شراء #' || i.no, s.name, '44', null, null, i.currency, -i.discount, null
  from purchase_invoices i join suppliers s on s.id = i.supplier_id where i.discount <> 0
  -- تسديد الموردين
  union all
  select p.day, 'supplier_pay', p.id, 'تسديد', 'تسديد إلى ' || s.name, '261', p.supplier_id, s.name, p.currency, p.amount, null
  from supplier_payments p join suppliers s on s.id = p.supplier_id
  union all
  select p.day, 'supplier_pay', p.id, 'تسديد', 'تسديد إلى ' || s.name, '181',
         coalesce(p.account_id, (select id from d where d.currency = p.currency)), a.name, p.currency, -p.amount, null
  from supplier_payments p join suppliers s on s.id = p.supplier_id
  left join money_accounts a on a.id = coalesce(p.account_id, (select id from d where d.currency = p.currency))
  -- الرواتب: استحقاق الشهر (آخر يوم بالشهر، أو اليوم إذا الشهر ما خلص)
  union all
  select least((p.month + interval '1 month - 1 day')::date, current_date), 'payroll', p.worker_id, 'رواتب ' || to_char(p.month, 'YYYY-MM'), p.full_name,
         '31', null, null, p.currency, p.earned + p.bonus - p.deduction + coalesce(s.ss, 0), null
  from monthly_payroll p
  left join lateral (select sum(amount) as ss from worker_payments wp where wp.worker_id = p.worker_id and wp.ss and wp.kind = 'deduction'
                     and date_trunc('month', wp.day) = p.month and wp.currency = p.currency) s on true
  where p.earned + p.bonus - p.deduction + coalesce(s.ss, 0) <> 0
  union all
  select least((p.month + interval '1 month - 1 day')::date, current_date), 'payroll', p.worker_id, 'رواتب ' || to_char(p.month, 'YYYY-MM'), p.full_name,
         '262', p.worker_id, p.full_name, p.currency, -(p.earned + p.bonus - p.deduction), null
  from monthly_payroll p where p.earned + p.bonus - p.deduction <> 0
  union all
  select least((date_trunc('month', wp.day) + interval '1 month - 1 day')::date, current_date), 'payroll', wp.worker_id,
         'رواتب ' || to_char(wp.day, 'YYYY-MM'), w.full_name, '263', null, null, wp.currency, -wp.amount, null
  from worker_payments wp join workers w on w.id = wp.worker_id where wp.ss and wp.kind = 'deduction'
  -- دفع الرواتب والسلف
  union all
  select p.day, 'wage_pay', p.id, case p.kind when 'advance' then 'سلفة' else 'راتب' end, w.full_name, '262', p.worker_id, w.full_name, p.currency, p.amount, null
  from worker_payments p join workers w on w.id = p.worker_id where p.kind in ('advance', 'salary')
  union all
  select p.day, 'wage_pay', p.id, case p.kind when 'advance' then 'سلفة' else 'راتب' end, w.full_name, '181',
         coalesce(p.account_id, (select id from d where d.currency = p.currency)), a.name, p.currency, -p.amount, null
  from worker_payments p join workers w on w.id = p.worker_id
  left join money_accounts a on a.id = coalesce(p.account_id, (select id from d where d.currency = p.currency))
  where p.kind in ('advance', 'salary')
  -- حصة المعمل من الضمان
  union all
  select (l.month + interval '1 month - 1 day')::date, 'ss', l.worker_id, 'ضمان ' || to_char(l.month, 'YYYY-MM'), w.full_name, '39', null, null, l.currency, l.employer, null
  from ss_lines l join workers w on w.id = l.worker_id where l.employer <> 0
  union all
  select (l.month + interval '1 month - 1 day')::date, 'ss', l.worker_id, 'ضمان ' || to_char(l.month, 'YYYY-MM'), w.full_name, '263', null, null, l.currency, -l.employer, null
  from ss_lines l join workers w on w.id = l.worker_id where l.employer <> 0
  -- المصاريف: من الصندوق أو من العهدة. دفع الضمان الاجتماعي يسدد المستحق
  union all
  select e.day, 'expense', e.id, 'مصروف', e.category || coalesce(': ' || e.note, ''),
         case when e.category = 'الضمان الاجتماعي' then '263' else '34' end, null, e.category, e.currency, e.amount, null
  from expenses e
  union all
  select e.day, 'expense', e.id, 'مصروف', e.category || coalesce(': ' || e.note, ''), '181',
         coalesce(e.account_id, (select id from d where d.currency = e.currency)), a.name, e.currency, -e.amount, null
  from expenses e left join money_accounts a on a.id = coalesce(e.account_id, (select id from d where d.currency = e.currency))
  where e.custody_id is null
  union all
  select e.day, 'expense', e.id, 'مصروف', e.category || coalesce(': ' || e.note, ''), '163', e.custody_id, 'عهدة #' || c.no || ' ' || c.person, e.currency, -e.amount, null
  from expenses e join custody c on c.id = e.custody_id
  -- العهد
  union all
  select c.day, 'custody', c.id, 'عهدة #' || c.no, c.person, '163', c.id, 'عهدة #' || c.no || ' ' || c.person, c.currency, c.amount, null
  from custody c
  union all
  select c.day, 'custody', c.id, 'عهدة #' || c.no, c.person, '181',
         coalesce(c.account_id, (select id from d where d.currency = c.currency)), a.name, c.currency, -c.amount, null
  from custody c left join money_accounts a on a.id = coalesce(c.account_id, (select id from d where d.currency = c.currency))
  union all
  select c.settled_on, 'custody_back', c.id, 'تسوية عهدة #' || c.no, c.person, '181',
         coalesce(c.account_id, (select id from d where d.currency = c.currency)), a.name, c.currency, c.returned, null
  from custody c left join money_accounts a on a.id = coalesce(c.account_id, (select id from d where d.currency = c.currency))
  where c.status = 'settled' and c.returned <> 0
  union all
  select c.settled_on, 'custody_back', c.id, 'تسوية عهدة #' || c.no, c.person, '163', c.id, 'عهدة #' || c.no || ' ' || c.person, c.currency, -c.returned, null
  from custody c where c.status = 'settled' and c.returned <> 0
  -- حركات الصندوق اليدوية: الرصيد الافتتاحي والإيداع والسحب مقابل «أرصدة افتتاحية وتسويات»
  -- التحويل والتصريف حركتين مربوطة تمر بحساب وسيط، والدولار بالتصريف ياخذ السعر الفعلي
  union all
  select x.day, 'cash', coalesce(x.pair_id, x.id), case x.kind when 'opening' then 'رصيد افتتاحي' when 'deposit' then 'إيداع' when 'withdraw' then 'سحب'
                   when 'transfer' then 'تحويل' else 'تصريف عملة' end, coalesce(x.note, ''), '181',
         coalesce(x.account_id, (select id from d where d.currency = x.currency)), a.name, x.currency, x.amount,
         case when x.pair_id is not null and x.currency = 'USD' then
           (select abs(sum(y.amount)) / abs(x.amount) from cash_entries y where y.pair_id = x.pair_id and y.currency = 'IQD' having count(*) > 0) end
  from cash_entries x left join money_accounts a on a.id = coalesce(x.account_id, (select id from d where d.currency = x.currency))
  union all
  select x.day, 'cash', coalesce(x.pair_id, x.id), case x.kind when 'opening' then 'رصيد افتتاحي' when 'deposit' then 'إيداع' when 'withdraw' then 'سحب'
                   when 'transfer' then 'تحويل' else 'تصريف عملة' end, coalesce(x.note, ''),
         case when x.pair_id is null then '231'
              when exists (select 1 from cash_entries y where y.pair_id = x.pair_id and y.currency <> x.currency) then '183'
              else '182' end,
         null, null, x.currency, -x.amount,
         case when x.pair_id is not null and x.currency = 'USD' then
           (select abs(sum(y.amount)) / abs(x.amount) from cash_entries y where y.pair_id = x.pair_id and y.currency = 'IQD' having count(*) > 0) end
  from cash_entries x
  -- جرد الصندوق
  union all
  select k.day, 'count', k.id, 'جرد صندوق', coalesce(k.note, ''), '181',
         coalesce(k.account_id, (select id from d where d.currency = k.currency)), a.name, k.currency, k.diff, null
  from cash_counts k left join money_accounts a on a.id = coalesce(k.account_id, (select id from d where d.currency = k.currency))
  where k.diff <> 0
  union all
  select k.day, 'count', k.id, 'جرد صندوق', coalesce(k.note, ''), case when k.diff > 0 then '43' else '37' end, null, null, k.currency, -k.diff, null
  from cash_counts k where k.diff <> 0
  -- الشركاء
  union all
  select m.day, 'partner', m.id, case m.kind when 'capital' then 'رأس مال' else 'سحب شريك' end, pt.name || coalesce(' · ' || m.note, ''),
         case m.kind when 'capital' then '211' else '212' end, m.partner_id, pt.name, m.currency,
         case m.kind when 'capital' then -m.amount else m.amount end, null
  from partner_moves m join partners pt on pt.id = m.partner_id
  union all
  select m.day, 'partner', m.id, case m.kind when 'capital' then 'رأس مال' else 'سحب شريك' end, pt.name || coalesce(' · ' || m.note, ''), '181',
         coalesce(m.account_id, (select id from d where d.currency = m.currency)), a.name, m.currency,
         case m.kind when 'capital' then m.amount else -m.amount end, null
  from partner_moves m join partners pt on pt.id = m.partner_id
  left join money_accounts a on a.id = coalesce(m.account_id, (select id from d where d.currency = m.currency))
  -- البناء
  union all
  select b.day, 'build', b.id, 'بناء #' || p.no, p.name || ' · ' || b.description, '121', b.project_id, p.name, b.currency, b.amount, null
  from build_entries b join build_projects p on p.id = b.project_id
  union all
  select b.day, 'build', b.id, 'بناء #' || p.no, p.name || ' · ' || b.description, '181',
         coalesce(b.account_id, (select id from d where d.currency = b.currency)), a.name, b.currency, -b.amount, null
  from build_entries b join build_projects p on p.id = b.project_id
  left join money_accounts a on a.id = coalesce(b.account_id, (select id from d where d.currency = b.currency))
  -- الأصول: اللي من بناء ينقل من «بناء تحت التنفيذ»، واللي انضاف يدوي (مو من فاتورة) رصيد افتتاحي
  union all
  select a.purchase_day, 'asset', a.id, 'أصل ' || a.code, a.name, '111', a.id, a.name, a.currency, a.cost, null
  from assets a where a.cost > 0 and not exists (select 1 from purchase_lines l where l.asset_id = a.id)
  union all
  select a.purchase_day, 'asset', a.id, 'أصل ' || a.code, a.name,
         case when exists (select 1 from build_projects b where b.asset_id = a.id) then '121' else '231' end,
         (select b.id from build_projects b where b.asset_id = a.id limit 1), null, a.currency, -a.cost, null
  from assets a where a.cost > 0 and not exists (select 1 from purchase_lines l where l.asset_id = a.id)
  -- الاندثار الشهري
  union all
  select least((m.month + interval '1 month - 1 day')::date, current_date), 'depreciation', m.asset_id, 'اندثار ' || to_char(m.month, 'YYYY-MM'), a.name,
         '36', null, null, m.currency, m.amount, null
  from asset_depreciation_monthly m join assets a on a.id = m.asset_id where m.amount <> 0
  union all
  select least((m.month + interval '1 month - 1 day')::date, current_date), 'depreciation', m.asset_id, 'اندثار ' || to_char(m.month, 'YYYY-MM'), a.name,
         '112', m.asset_id, a.name, m.currency, -m.amount, null
  from asset_depreciation_monthly m join assets a on a.id = m.asset_id where m.amount <> 0
  -- شطب أو بيع أصل: تطلع كلفته واندثاره، والباقي خسارة
  union all
  select a.disposed_on, 'disposal', a.id, 'شطب أصل ' || a.code, a.name, '111', a.id, a.name, a.currency, -a.cost, null
  from assets a where a.status in ('disposed', 'sold') and a.cost > 0
  union all
  select a.disposed_on, 'disposal', a.id, 'شطب أصل ' || a.code, a.name, '112', a.id, a.name, a.currency, v.depreciated, null
  from asset_values v join assets a on a.id = v.id where a.status in ('disposed', 'sold') and v.depreciated <> 0
  union all
  select a.disposed_on, 'disposal', a.id, 'شطب أصل ' || a.code, a.name, '37', null, null, a.currency, v.book_value, null
  from asset_values v join assets a on a.id = v.id where a.status in ('disposed', 'sold') and v.book_value <> 0
  -- المخزن: الصرف للأوامر أو للصيانة، الجرد، والاستلام اللي مو من فاتورة شراء
  union all
  select s.day, 'stock', s.id, case s.kind when 'issue' then 'صرف مخزن' when 'adjust' then 'جرد مخزن' else 'استلام مخزن' end, mt.name,
         case when s.kind = 'issue' and s.maintenance_id is not null then '33'
              when s.kind = 'issue' then '32'
              when s.kind = 'adjust' and s.qty > 0 then '43'
              when s.kind = 'adjust' then '37'
              else '231' end,
         s.order_id, (select 'أمر #' || o.no from work_orders o where o.id = s.order_id), mt.currency,
         case when s.kind = 'issue' then s.qty * s.unit_price else -s.qty * s.unit_price end, null
  from stock_moves s join materials mt on mt.id = s.material_id
  where s.unit_price <> 0 and (s.kind <> 'receive' or s.purchase_invoice_id is null)
  union all
  select s.day, 'stock', s.id, case s.kind when 'issue' then 'صرف مخزن' when 'adjust' then 'جرد مخزن' else 'استلام مخزن' end, mt.name,
         '131', s.material_id, mt.name, mt.currency,
         case when s.kind = 'issue' then -s.qty * s.unit_price else s.qty * s.unit_price end, null
  from stock_moves s join materials mt on mt.id = s.material_id
  where s.unit_price <> 0 and (s.kind <> 'receive' or s.purchase_invoice_id is null)
  -- القيود اليدوية
  union all
  select e.day, 'journal', e.id, 'قيد #' || e.no, e.memo || coalesce(' · ' || l.note, ''), l.account, null, l.party, l.currency, l.debit - l.credit, null
  from journal_entries e join journal_lines l on l.entry_id = e.id
)
select x.day, x.src, x.src_id, x.ref, x.memo, x.account, x.party_id, x.party, x.currency,
       greatest(x.amount, 0) as debit, greatest(-x.amount, 0) as credit, x.amount,
       case when x.currency = 'IQD' then 1 else coalesce(x.rate_fix, usd_rate_on(x.day)) end as rate,
       round(x.amount * case when x.currency = 'IQD' then 1 else coalesce(x.rate_fix, usd_rate_on(x.day)) end, 2) as amount_iqd
from x
where x.amount <> 0 and x.day is not null and has_role('manager', 'accountant');  -- القيود للمدير والمحاسب بس

-- ميزان المراجعة: لكل حساب وعملة، الرصيد قبل الفترة وحركة الفترة (بعملتها وبالدينار)
create or replace function gl_trial_balance(p_from date, p_to date)
returns table (account text, currency text, open_amt numeric, open_iqd numeric, debit numeric, credit numeric, debit_iqd numeric, credit_iqd numeric)
language sql stable set search_path = public as $$
  select account, currency,
         coalesce(sum(amount) filter (where p_from is not null and day < p_from), 0),
         coalesce(sum(amount_iqd) filter (where p_from is not null and day < p_from), 0),
         coalesce(sum(debit) filter (where p_from is null or day >= p_from), 0),
         coalesce(sum(credit) filter (where p_from is null or day >= p_from), 0),
         coalesce(sum(greatest(amount_iqd, 0)) filter (where p_from is null or day >= p_from), 0),
         coalesce(sum(greatest(-amount_iqd, 0)) filter (where p_from is null or day >= p_from), 0)
  from gl_lines
  where day <= coalesce(p_to, current_date)
  group by account, currency
$$;

-- كشف حساب: الرصيد قبل الفترة (لحساب أو لحساب ويا طرف معين)
create or replace function gl_opening(p_account text, p_party uuid, p_before date)
returns table (currency text, amt numeric, iqd numeric)
language sql stable set search_path = public as $$
  select currency, coalesce(sum(amount), 0), coalesce(sum(amount_iqd), 0)
  from gl_lines
  where (account = p_account or account like p_account || '_%') and (p_party is null or party_id = p_party) and day < p_before
  group by currency
$$;

-- صلاحيات: الحسابات للمدير والمحاسب
alter table gl_accounts enable row level security;
alter table journal_entries enable row level security;
alter table journal_lines enable row level security;
drop policy if exists gl_accounts_read on gl_accounts;
create policy gl_accounts_read on gl_accounts for select using (has_role('manager', 'accountant'));
drop policy if exists gl_accounts_write on gl_accounts;
create policy gl_accounts_write on gl_accounts for all using (has_role('manager', 'accountant') and not system) with check (has_role('manager', 'accountant') and not system);
drop policy if exists journal_entries_all on journal_entries;
create policy journal_entries_all on journal_entries for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
drop policy if exists journal_lines_all on journal_lines;
create policy journal_lines_all on journal_lines for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
grant select, insert, update, delete on gl_accounts, journal_entries, journal_lines to authenticated;
grant usage, select on sequence journal_no to authenticated;
grant select on gl_lines, invoice_totals, customer_balances, cash_ledger to authenticated;
grant execute on function gl_trial_balance(date, date), gl_opening(text, uuid, date), post_journal(date, text, jsonb) to authenticated;

-- الدالة الجديدة ما تنفتح لغير المسجلين
revoke execute on function usd_rate_on(date), gl_trial_balance(date, date), gl_opening(text, uuid, date), post_journal(date, text, jsonb), run_social_security(date) from public, anon;

-- =====================================================================
-- قفل الشهر والسجل للجداول الجديدة
-- =====================================================================
alter table payment_deductions enable row level security;
drop policy if exists payment_deductions_all on payment_deductions;
create policy payment_deductions_all on payment_deductions for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
grant select, insert, update, delete on payment_deductions to authenticated;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('payment_deductions', null, 'day'), ('journal_entries', null, 'day'), ('journal_lines', 'journal_entries', 'entry_id'), ('delivery_notes', null, 'day')
  ) as v(t, parent, col) loop
    if r.t = 'delivery_notes' then continue; end if;  -- التسليم مو حركة مالية
    execute format('drop trigger if exists %I_lock on %I', r.t, r.t);
    if r.parent is null then
      execute format('create trigger %I_lock before insert or update or delete on %I for each row execute function check_period_lock('''', %L)', r.t, r.t, r.col);
    else
      execute format('create trigger %I_lock before insert or update or delete on %I for each row execute function check_period_lock(%L, %L)', r.t, r.t, r.parent, r.col);
    end if;
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['payment_deductions', 'journal_entries', 'journal_lines', 'gl_accounts', 'usd_rates', 'ss_lines', 'delivery_notes', 'delivery_lines'] loop
    execute format('drop trigger if exists %I_audit on %I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on %I for each row execute function audit()', t, t);
  end loop;
end $$;
