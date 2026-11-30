-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- تطوير الحسابات: الشركاء ورأس المال، العهد النقدية، جرد الصندوق، ميزانية المصاريف، قفل الشهر

-- =====================================================================
-- الشركاء: رأس المال والسحوبات (ما تدخل بالمصاريف ولا بالربح)
-- =====================================================================
create table if not exists partners (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  share_pct numeric(5, 2) check (share_pct is null or (share_pct >= 0 and share_pct <= 100)),
  phone text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists partner_moves (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references partners (id) on delete restrict,
  day date not null default current_date,
  kind text not null check (kind in ('capital', 'drawing')),
  amount numeric(16, 2) not null check (amount > 0),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  method text not null default 'cash' check (method in ('cash', 'transfer', 'cheque')),
  account_id uuid references money_accounts (id) on delete restrict,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create index if not exists partner_moves_partner on partner_moves (partner_id, day);

-- =====================================================================
-- العهدة النقدية: فلوس تنطى لشخص يشتري بيها، ويرجع بالوصولات (مصاريف مربوطة بالعهدة) والباقي
-- =====================================================================
create sequence if not exists custody_no start 1;
create table if not exists custody (
  id uuid primary key default gen_random_uuid(),
  no int not null unique default nextval('custody_no'),
  worker_id uuid references workers (id) on delete set null,
  person text not null,
  day date not null default current_date,
  amount numeric(16, 2) not null check (amount > 0),
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  account_id uuid references money_accounts (id) on delete restrict,
  purpose text,
  status text not null default 'open' check (status in ('open', 'settled')),
  settled_on date,
  returned numeric(16, 2) not null default 0,  -- موجب: رجّع الباقي للصندوق، سالب: انطيناه فوق العهدة
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  updated_at timestamptz not null default now(),
  check (status = 'open' or settled_on is not null)
);
alter table expenses add column if not exists custody_id uuid references custody (id) on delete restrict;
create index if not exists expenses_custody on expenses (custody_id) where custody_id is not null;

create or replace view custody_totals with (security_invoker = true) as
select c.id as custody_id, c.amount, c.currency, c.returned,
       coalesce(s.spent, 0) as spent,
       c.amount - coalesce(s.spent, 0) - c.returned as remaining
from custody c
left join lateral (select sum(amount) as spent from expenses e where e.custody_id = c.id) s on true;

-- =====================================================================
-- جرد الصندوق اليومي: النقد الموجود فعلاً مقابل المفروض، والفرق ينسجل حركة
-- =====================================================================
create table if not exists cash_counts (
  id uuid primary key default gen_random_uuid(),
  day date not null default current_date,
  account_id uuid references money_accounts (id) on delete restrict,
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  expected numeric(16, 2) not null,
  counted numeric(16, 2) not null check (counted >= 0),
  diff numeric(16, 2) not null,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create index if not exists cash_counts_day on cash_counts (day);

do $$
declare t text;
begin
  foreach t in array array['partner_moves', 'custody', 'cash_counts'] loop
    execute format('drop trigger if exists %I_account on %I', t, t);
    execute format('create trigger %I_account before insert or update on %I for each row execute function check_account_currency()', t, t);
  end loop;
end $$;

-- =====================================================================
-- ميزانية المصاريف: سقف شهري لكل نوع مصروف
-- =====================================================================
create table if not exists expense_budgets (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  currency text not null default 'IQD' check (currency in ('IQD', 'USD')),
  monthly numeric(16, 2) not null check (monthly > 0),
  unique (category, currency)
);

-- دفتر الصندوق: نفس 0021، ويا الشركاء والعهد وفروقات الجرد. مصروف العهدة ما ينحسب مرتين (طلع من الصندوق وقت العهدة)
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
from cash_counts k where k.diff <> 0;

-- =====================================================================
-- قفل الشهر: الحركات لحد هذا التاريخ ما تنضاف ولا تتعدل ولا تنحذف
-- =====================================================================
alter table settings add column if not exists locked_until date;

create or replace function check_period_lock() returns trigger language plpgsql set search_path = public as $$
declare
  lk date;
  d_old date;
  d_new date;
begin
  select locked_until into lk from settings where id = 1;
  if lk is null then return coalesce(new, old); end if;
  if tg_argv[0] <> '' then
    -- البنود: نشوف تاريخ الرأس
    if tg_op <> 'INSERT' then execute format('select day from %I where id = $1', tg_argv[0]) into d_old using (to_jsonb(old) ->> tg_argv[1])::uuid; end if;
    if tg_op <> 'DELETE' then execute format('select day from %I where id = $1', tg_argv[0]) into d_new using (to_jsonb(new) ->> tg_argv[1])::uuid; end if;
  else
    if tg_op <> 'INSERT' then d_old := (to_jsonb(old) ->> tg_argv[1])::date; end if;
    if tg_op <> 'DELETE' then d_new := (to_jsonb(new) ->> tg_argv[1])::date; end if;
  end if;
  if d_old <= lk or d_new <= lk then
    raise exception 'الحسابات مقفولة لحد % . اطلب من المدير يفتح الشهر إذا لازم تعدل.', lk using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('customer_payments', null, 'day'), ('supplier_payments', null, 'day'), ('expenses', null, 'day'),
    ('cash_entries', null, 'day'), ('worker_payments', null, 'day'), ('invoices', null, 'day'),
    ('purchase_invoices', null, 'day'), ('credit_notes', null, 'day'), ('stock_moves', null, 'day'),
    ('build_entries', null, 'day'), ('partner_moves', null, 'day'), ('custody', null, 'day'),
    ('cash_counts', null, 'day'), ('attendance', null, 'day'),
    ('invoice_lines', 'invoices', 'invoice_id'), ('purchase_lines', 'purchase_invoices', 'invoice_id')
  ) as v(t, parent, col) loop
    execute format('drop trigger if exists %I_lock on %I', r.t, r.t);
    if r.parent is null then
      execute format('create trigger %I_lock before insert or update or delete on %I for each row execute function check_period_lock('''', %L)', r.t, r.t, r.col);
    else
      execute format('create trigger %I_lock before insert or update or delete on %I for each row execute function check_period_lock(%L, %L)', r.t, r.t, r.parent, r.col);
    end if;
  end loop;
end $$;

-- المحاسب يقفل للأمام بس، والمدير يقدر يفتح
create or replace function set_period_lock(p_until date) returns date language plpgsql security definer set search_path = public as $$
declare
  lk date;
begin
  if not has_role('manager', 'accountant') then
    raise exception 'ليس لديك صلاحية' using errcode = '42501';
  end if;
  select locked_until into lk from settings where id = 1;
  if (p_until is null or p_until < coalesce(lk, p_until)) and not has_role('manager') then
    raise exception 'فتح شهر مقفول للمدير بس' using errcode = '42501';
  end if;
  update settings set locked_until = p_until where id = 1;
  return p_until;
end $$;

-- =====================================================================
-- الصلاحيات والسجل
-- =====================================================================
alter table partners enable row level security;
alter table partner_moves enable row level security;
alter table custody enable row level security;
alter table cash_counts enable row level security;
alter table expense_budgets enable row level security;

do $$
declare t text;
begin
  foreach t in array array['partners', 'partner_moves', 'custody', 'cash_counts', 'expense_budgets'] loop
    execute format('drop policy if exists %I_all on %I', t, t);
    execute format('create policy %I_all on %I for all using (has_role(''manager'', ''accountant'')) with check (has_role(''manager'', ''accountant''))', t, t);
    execute format('drop trigger if exists %I_audit on %I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on %I for each row execute function audit()', t, t);
  end loop;
end $$;

grant select, insert, update, delete on partners, partner_moves, custody, cash_counts, expense_budgets to authenticated;
grant select on custody_totals, cash_ledger, account_balances to authenticated;
grant usage, select on sequence custody_no to authenticated;
grant execute on function set_period_lock(date) to authenticated;
