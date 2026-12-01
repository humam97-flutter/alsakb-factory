-- ينعاد تشغيله بأمان
-- تسريع قاعدة البيانات:
--  1) سياسات الـ RLS كانت تنادي current_role_name() و has_role() و auth.uid() لكل سطر بالجدول
--     (يعني استعلام على profiles لكل سطر). نلفها بـ (select ...) فتنحسب مرة وحدة بكل استعلام.
--     نفس الشرط بالضبط، بس أسرع بكثير بالجداول الكبيرة.
--  2) فهارس للأعمدة المرتبطة (foreign keys) اللي ما عدها فهرس، حتى تصير صفحات التفاصيل والأرصدة أسرع.
--  3) فهارس لأكثر الفلاتر والترتيبات استعمالاً.
--  4) دالة my_access ترجع الاسم والهاتف هم، فالصفحة تعرف المستخدم بطلب واحد بدل ثلاثة.

-- ---------- 1) RLS: حساب الصلاحية مرة وحدة بدل كل سطر ----------
do $$
declare
  p record;
  q text;
  c text;
  -- نلف الدالة بس إذا مو ملفوفة قبل
  re_role constant text := '(?<!SELECT )has_role\(VARIADIC ARRAY\[[^\]]*\]\)';
  re_name constant text := '(?<!SELECT )current_role_name\(\)';
  re_uid  constant text := '(?<!SELECT )auth\.uid\(\)';
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') ~ (re_role || '|' || re_name || '|' || re_uid)
        or coalesce(with_check, '') ~ (re_role || '|' || re_name || '|' || re_uid))
  loop
    q := p.qual;
    c := p.with_check;
    if q is not null then
      q := regexp_replace(q, re_role, '( SELECT \& )', 'g');
      q := regexp_replace(q, re_name, '( SELECT current_role_name() )', 'g');
      q := regexp_replace(q, re_uid, '( SELECT auth.uid() )', 'g');
    end if;
    if c is not null then
      c := regexp_replace(c, re_role, '( SELECT \& )', 'g');
      c := regexp_replace(c, re_name, '( SELECT current_role_name() )', 'g');
      c := regexp_replace(c, re_uid, '( SELECT auth.uid() )', 'g');
    end if;
    execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
      || case when q is not null then format(' using (%s)', q) else '' end
      || case when c is not null then format(' with check (%s)', c) else '' end;
  end loop;
end $$;

-- ---------- 2) فهارس الأعمدة المرتبطة ----------
-- كل عمود مرتبط بجدول ثاني وما عنده فهرس (عدا أعمدة «منو سوّاها» اللي ما ينبحث بيها)
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, cl.relname as tname, a.attname as col
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f'
      and array_length(c.conkey, 1) = 1
      and c.connamespace = 'public'::regnamespace
      and a.attname not in ('created_by', 'updated_by', 'done_by', 'decided_by')
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
  loop
    execute format('create index if not exists %I on %s (%I)', left(r.tname || '_' || r.col || '_fk', 63), r.tbl, r.col);
  end loop;
end $$;

-- ---------- 3) فلاتر وترتيبات شائعة ----------
create index if not exists work_orders_status_due on work_orders (status, due_date);
create index if not exists work_order_stages_status_end on work_order_stages (status, plan_end);
create index if not exists stock_moves_kind_day on stock_moves (kind, day);
create index if not exists attendance_day on attendance (day);
create index if not exists invoices_due on invoices (due_date) where not cancelled;
create index if not exists purchase_invoices_due on purchase_invoices (due_date);
create index if not exists cheques_status_due on cheques (status, due_date);
create index if not exists maintenance_open on maintenance (state) where state <> 'done';
create index if not exists maintenance_plans_due on maintenance_plans (next_due) where active;
create index if not exists cut_plans_done on cut_plans (done_at) where status = 'done';

-- ---------- 4) my_access ترجع بيانات المستخدم كاملة ----------
create or replace function my_access() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'phone', p.phone,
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

analyze;
