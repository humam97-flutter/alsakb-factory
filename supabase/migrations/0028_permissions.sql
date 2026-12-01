-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- الوظائف والصلاحيات:
--  * كل وظيفة إلها مستوى وصول للبيانات (الدور القديم) وقائمة أقسام تشوفها
--  * كل موظف ينربط بوظيفة، والمدير يضيف أو يشيل أقسام إله بالذات
--  * «مهامه فقط»: الموظف يشوف بس المراحل المسندة إله وأوامرها
--  * ينربط حساب الدخول بسجل العامل حتى نعرف مهامه
-- الأدوار القديمة والـ RLS مالتها تبقى مثل ما هي. هنا نضيف سياسات «مقيِّدة» (restrictive) فوكها، تضيّق بس وما توسّع.

-- ---------- الوظائف ----------
create table if not exists job_titles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  base_role app_role not null default 'operator',      -- مستوى الوصول للبيانات
  perms text[] not null default '{}',                    -- الأقسام اللي يشوفها
  own_tasks_only boolean not null default false,         -- يشوف مهامه فقط
  notes text,
  position int not null default 0,
  created_at timestamptz not null default now()
);

alter table profiles add column if not exists job_id uuid references job_titles (id) on delete set null;
alter table profiles add column if not exists worker_id uuid references workers (id) on delete set null;
alter table profiles add column if not exists perms_add text[] not null default '{}';     -- أقسام زايدة على وظيفته
alter table profiles add column if not exists perms_remove text[] not null default '{}';  -- أقسام مشالة منه
alter table profiles add column if not exists own_tasks_only boolean;                     -- null = حسب الوظيفة
create unique index if not exists profiles_worker_uniq on profiles (worker_id) where worker_id is not null;

-- ---------- دوال الصلاحية ----------
create or replace function my_access() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', p.role,
    'job_id', p.job_id,
    'job_name', j.name,
    'job_perms', j.perms,
    'perms_add', p.perms_add,
    'perms_remove', p.perms_remove,
    'own_only', p.role <> 'manager' and coalesce(p.own_tasks_only, j.own_tasks_only, false),
    'worker_id', p.worker_id)
  from profiles p left join job_titles j on j.id = p.job_id
  where p.id = auth.uid() and p.active
$$;

-- هل المستخدم الحالي يشوف هذا القسم؟ المدير يشوف كل شي، واللي بدون وظيفة ياخذ كل أقسام دوره (السلوك القديم)
create or replace function has_perm(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.role = 'manager'
      or ((j.id is null or k = any (j.perms) or k = any (p.perms_add)) and not (k = any (p.perms_remove)))
    from profiles p left join job_titles j on j.id = p.job_id
    where p.id = auth.uid() and p.active), false)
$$;

create or replace function my_own_only() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.role <> 'manager' and coalesce(p.own_tasks_only, j.own_tasks_only, false)
    from profiles p left join job_titles j on j.id = p.job_id
    where p.id = auth.uid() and p.active), false)
$$;

create or replace function my_worker_id() returns uuid
language sql stable security definer set search_path = public as $$
  select worker_id from profiles where id = auth.uid() and active
$$;

-- الأمر يخص الموظف إذا عنده بيه مرحلة مسندة إله
create or replace function is_my_order(oid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from work_order_stages s where s.order_id = oid and s.worker_id is not null and s.worker_id = my_worker_id())
$$;

grant execute on function my_access(), has_perm(text), my_own_only(), my_worker_id(), is_my_order(uuid) to authenticated;

-- الدور يتبع الوظيفة: لما تتغير وظيفة الموظف أو مستوى الوظيفة
create or replace function profile_role_from_job() returns trigger language plpgsql as $$
begin
  if new.job_id is not null then
    select base_role into new.role from job_titles where id = new.job_id;
  end if;
  return new;
end $$;
drop trigger if exists profiles_role_from_job on profiles;
create trigger profiles_role_from_job before insert or update of job_id on profiles
  for each row execute function profile_role_from_job();

create or replace function job_role_to_profiles() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.base_role is distinct from old.base_role then
    update profiles set role = new.base_role where job_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists job_titles_role on job_titles;
create trigger job_titles_role after update of base_role on job_titles
  for each row execute function job_role_to_profiles();

alter table job_titles enable row level security;
drop policy if exists job_titles_read on job_titles;
drop policy if exists job_titles_write on job_titles;
create policy job_titles_read on job_titles for select using (current_role_name() is not null);
create policy job_titles_write on job_titles for all using (has_role('manager')) with check (has_role('manager'));

-- ---------- تقييد الأقسام بقاعدة البيانات ----------
-- الجداول اللي تخص قسم واحد بس. اللي ما عنده القسم ما يقرا ولا يكتب بيها.
-- الحركات اللي تولدها الـ triggers (القيود، الأرصدة) تعبر حتى ما ينكسر شي.
do $$
declare
  m jsonb := '{
    "accounts": ["cash_entries", "partners", "partner_moves", "custody", "cash_counts", "expense_budgets", "journal_entries", "journal_lines", "bank_lines"],
    "sales": ["quotes", "quote_lines"],
    "payroll": ["ss_lines"],
    "projects": ["project_milestones", "guarantees", "tenders"],
    "construction": ["build_projects", "build_entries"],
    "documents": ["documents", "letter_templates"]
  }';
  k text;
  t text;
begin
  for k in select jsonb_object_keys(m) loop
    for t in select jsonb_array_elements_text(m -> k) loop
      if to_regclass('public.' || t) is not null then
        execute format('drop policy if exists perm_section on %I', t);
        execute format('create policy perm_section on %I as restrictive for all to authenticated
          using ((select has_perm(%L)) or pg_trigger_depth() > 0)
          with check ((select has_perm(%L)) or pg_trigger_depth() > 0)', t, k, k);
      end if;
    end loop;
  end loop;
end $$;

-- ---------- «مهامه فقط» ----------
-- المراحل: بس المسندة إله
drop policy if exists own_tasks on work_order_stages;
create policy own_tasks on work_order_stages as restrictive for all to authenticated
  using (not (select my_own_only()) or worker_id = (select my_worker_id()) or pg_trigger_depth() > 0)
  with check (not (select my_own_only()) or worker_id = (select my_worker_id()) or pg_trigger_depth() > 0);

-- الأوامر وملفاتها: بس اللي بيها مرحلة إله
drop policy if exists own_tasks on work_orders;
create policy own_tasks on work_orders as restrictive for select to authenticated
  using (not (select my_own_only()) or is_my_order(id));
drop policy if exists own_tasks on order_files;
create policy own_tasks on order_files as restrictive for select to authenticated
  using (not (select my_own_only()) or is_my_order(order_id));
drop policy if exists own_tasks on calcs;
create policy own_tasks on calcs as restrictive for select to authenticated
  using (not (select my_own_only()) or (order_id is not null and is_my_order(order_id)));

-- باقي بيانات المعمل ما تبين إله
do $$
declare
  t text;
begin
  foreach t in array array[
    'materials', 'stock_moves', 'stock_vouchers', 'workers', 'attendance', 'maintenance_plans', 'offcuts', 'scrap',
    'plates', 'cut_plans', 'cut_parts', 'customers', 'suppliers', 'quality_checks', 'estimates', 'estimate_lines',
    'documents', 'document_files', 'purchase_requests', 'material_requests', 'material_request_lines', 'drawings',
    'projects', 'delivery_notes', 'delivery_lines', 'welds', 'ncrs', 'ndt_reports', 'hydro_tests', 'itp_items', 'material_certs'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists own_tasks on %I', t);
      execute format('create policy own_tasks on %I as restrictive for select to authenticated using (not (select my_own_only()) or pg_trigger_depth() > 0)', t);
    end if;
  end loop;
end $$;

-- ---------- وظائف جاهزة (تقدر تعدلها أو تحذفها) ----------
insert into job_titles (name, base_role, perms, own_tasks_only, notes, position) values
  ('مدير عام', 'manager', '{}', false, 'يشوف كل شي ويدير المستخدمين', 1),
  ('مدير إنتاج', 'production',
    '{dashboard,tasks,assistant,orders,production,floor,cutting,engineering,quality,machines,maintenance,stock,deliveries,workers,purchases,weight,import}', false,
    'التشغيل كامل بدون أسعار وأجور', 2),
  ('أمين مخزن', 'storekeeper',
    '{dashboard,assistant,orders,stock,machines,deliveries,purchases,weight,import}', false,
    'المواد وحركات المخزن وطلبات الشراء', 3),
  ('محاسب', 'accountant',
    '{dashboard,assistant,orders,stock,deliveries,workers,projects,sales,purchases,payroll,accounts,assets,construction,documents,weight,import}', false,
    'المال والرواتب والمستندات', 4),
  ('مشغل ماكنة', 'operator',
    '{dashboard,tasks,floor,orders,machines,maintenance,weight,engineering}', false,
    'يحدّث المراحل ويبلّغ عن الأعطال', 5),
  ('عامل ورشة', 'operator', '{tasks,weight}', true,
    'يشوف المهام المسندة إله بس', 6)
on conflict (name) do nothing;

-- ربط الحسابات الموجودة بسجلات العمال لما يتطابق رقم الهاتف
update profiles p set worker_id = w.id
from workers w
where p.worker_id is null and w.active
  and regexp_replace(coalesce(w.phone, ''), '\D', '', 'g') <> ''
  and right(regexp_replace(w.phone, '\D', '', 'g'), 10) = right(regexp_replace(p.phone, '\D', '', 'g'), 10)
  and not exists (select 1 from profiles q where q.worker_id = w.id)
  and (select count(*) from workers w2 where right(regexp_replace(coalesce(w2.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(p.phone, '\D', '', 'g'), 10)) = 1;
