-- تطوير أوامر العمل والإنتاج (مثل Odoo MRP و ProShop و JobBOSS):
-- 1) مسارات تصنيع جاهزة (Routings) تنطبق على الأمر بضغطة
-- 2) تعليمات وقائمة فحص لكل مرحلة، وكمية منجزة ومرفوضة
-- 3) مؤقت وقت فعلي لكل عامل على كل مرحلة (شغل، تهيئة، توقف بسبب) والساعات تنحسب تلقائياً
-- 4) قائمة المواد المخططة للأمر (BOM) مقابل المصروف والموجود
-- 5) سبب إيقاف الأمر، وتاريخ إنجازه (لنسبة التسليم بالموعد)
-- يشغَّل مرة واحدة من SQL Editor بعد 0032 (ينعاد تشغيله بأمان)

-- ---------- مسارات التصنيع ----------
create table if not exists routings (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  product_type text,                 -- vessel, tank, structure, other
  notes text,
  active boolean not null default true,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);

create table if not exists routing_steps (
  id uuid primary key default gen_random_uuid(),
  routing_id uuid not null references routings (id) on delete cascade,
  position smallint not null,
  name text not null,
  work_center_id uuid references work_centers (id) on delete set null,
  machine_id uuid references machines (id) on delete set null,
  plan_hours numeric(8, 2),
  weight_pct numeric(5, 2),
  instructions text,
  checklist text[] not null default '{}'
);
create index if not exists routing_steps_routing on routing_steps (routing_id, position);

-- ---------- إضافات المرحلة ----------
alter table work_order_stages add column if not exists instructions text;                       -- تعليمات العمل
alter table work_order_stages add column if not exists checklist jsonb not null default '[]';    -- [{"t": "فحص الأبعاد", "ok": false}]
alter table work_order_stages add column if not exists qty_done numeric(14, 3) not null default 0;
alter table work_order_stages add column if not exists qty_rejected numeric(14, 3) not null default 0;
alter table work_order_stages add column if not exists started_at timestamptz;

-- ---------- إضافات الأمر ----------
alter table work_orders add column if not exists hold_reason text;
alter table work_orders add column if not exists routing_id uuid references routings (id) on delete set null;
alter table work_orders add column if not exists done_at timestamptz;

create or replace function order_done_at() returns trigger language plpgsql as $$
begin
  if new.status in ('done', 'delivered') and (tg_op = 'INSERT' or old.status not in ('done', 'delivered')) then
    new.done_at := coalesce(new.done_at, now());
  elsif new.status not in ('done', 'delivered') then
    new.done_at := null;
  end if;
  if new.status <> 'on_hold' then new.hold_reason := null; end if;
  return new;
end $$;
drop trigger if exists work_orders_done_at on work_orders;
create trigger work_orders_done_at before insert or update of status on work_orders for each row execute function order_done_at();

-- الأوامر المنجزة سابقاً: تاريخ الإنجاز من آخر مرحلة
update work_orders o set done_at = coalesce((select max(s.done_at) from work_order_stages s where s.order_id = o.id), o.updated_at)
where o.status in ('done', 'delivered') and o.done_at is null;

-- أول مرة تبدي المرحلة نسجل وقتها
create or replace function stage_started_at() returns trigger language plpgsql as $$
begin
  if new.status <> 'waiting' and new.started_at is null then new.started_at := now(); end if;
  if new.status = 'waiting' then new.started_at := null; end if;
  return new;
end $$;
drop trigger if exists work_order_stages_started on work_order_stages;
create trigger work_order_stages_started before update of status on work_order_stages for each row execute function stage_started_at();

-- ---------- سجل الوقت ----------
create table if not exists stage_time_logs (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references work_order_stages (id) on delete cascade,
  order_id uuid not null references work_orders (id) on delete cascade,
  worker_id uuid references workers (id) on delete set null,
  kind text not null default 'work' check (kind in ('work', 'setup', 'down')),
  reason text,                                -- سبب التوقف: انتظار مواد، عطل ماكنة...
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  minutes numeric(10, 1),                     -- ينحسب عند الإيقاف
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists stage_time_logs_stage on stage_time_logs (stage_id);
create index if not exists stage_time_logs_open on stage_time_logs (worker_id) where ended_at is null;
create index if not exists stage_time_logs_day on stage_time_logs (started_at);

create or replace function time_log_minutes() returns trigger language plpgsql as $$
begin
  if new.ended_at is not null then
    new.minutes := round((extract(epoch from (new.ended_at - new.started_at)) / 60)::numeric, 1);
  else
    new.minutes := null;
  end if;
  return new;
end $$;
drop trigger if exists stage_time_logs_minutes on stage_time_logs;
create trigger stage_time_logs_minutes before insert or update on stage_time_logs for each row execute function time_log_minutes();

-- ساعات المرحلة = مجموع الشغل والتهيئة المسجلة (حتى تنحسب بكلفة الماكنة تلقائياً)
create or replace function time_log_sync() returns trigger language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.stage_id, old.stage_id);
begin
  update work_order_stages set hours = (
    select round(sum(minutes) / 60, 2) from stage_time_logs where stage_id = sid and kind in ('work', 'setup') and minutes is not null
  ) where id = sid and exists (select 1 from stage_time_logs where stage_id = sid and minutes is not null);
  return null;
end $$;
drop trigger if exists stage_time_logs_sync on stage_time_logs;
create trigger stage_time_logs_sync after insert or update or delete on stage_time_logs for each row execute function time_log_sync();

-- ---------- قائمة المواد المخططة للأمر ----------
create table if not exists work_order_materials (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references work_orders (id) on delete cascade,
  material_id uuid references materials (id) on delete set null,
  description text,                           -- إذا المادة مو بالمخزن بعد
  qty_plan numeric(14, 3) not null check (qty_plan > 0),
  unit text,
  stage_id uuid references work_order_stages (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  check (material_id is not null or description is not null)
);
create index if not exists work_order_materials_order on work_order_materials (order_id);

-- المخطط مقابل المصروف للأمر والموجود بالمخزن
create or replace view work_order_material_status with (security_invoker = true) as
select b.id, b.order_id, b.material_id, b.description, b.qty_plan, coalesce(b.unit, m.unit) as unit, b.stage_id, b.note,
  m.name as material_name, coalesce(m.qty, 0) as on_hand,
  coalesce((select sum(s.qty) from stock_moves s where s.order_id = b.order_id and s.material_id = b.material_id and s.kind = 'issue'), 0) as issued
from work_order_materials b
left join materials m on m.id = b.material_id;

-- ---------- الصلاحيات ----------
alter table routings enable row level security;
alter table routing_steps enable row level security;
alter table stage_time_logs enable row level security;
alter table work_order_materials enable row level security;

drop policy if exists routings_read on routings;
drop policy if exists routings_write on routings;
create policy routings_read on routings for select using (current_role_name() is not null);
create policy routings_write on routings for all using (has_role('manager', 'production')) with check (has_role('manager', 'production'));
drop policy if exists routing_steps_read on routing_steps;
drop policy if exists routing_steps_write on routing_steps;
create policy routing_steps_read on routing_steps for select using (current_role_name() is not null);
create policy routing_steps_write on routing_steps for all using (has_role('manager', 'production')) with check (has_role('manager', 'production'));

drop policy if exists time_logs_read on stage_time_logs;
drop policy if exists time_logs_write on stage_time_logs;
create policy time_logs_read on stage_time_logs for select using (current_role_name() is not null);
create policy time_logs_write on stage_time_logs for all
  using (has_role('manager', 'production', 'operator')) with check (has_role('manager', 'production', 'operator'));

drop policy if exists wo_materials_read on work_order_materials;
drop policy if exists wo_materials_write on work_order_materials;
create policy wo_materials_read on work_order_materials for select using (current_role_name() is not null);
create policy wo_materials_write on work_order_materials for all
  using (has_role('manager', 'production', 'storekeeper')) with check (has_role('manager', 'production', 'storekeeper'));

-- «مهامه فقط»: العامل يشوف ويسجل وقته هو بس
do $$ begin
  if to_regprocedure('my_own_only()') is not null then
    drop policy if exists own_tasks on stage_time_logs;
    create policy own_tasks on stage_time_logs as restrictive for all to authenticated
      using (not (select my_own_only()) or worker_id = (select my_worker_id()) or pg_trigger_depth() > 0)
      with check (not (select my_own_only()) or worker_id = (select my_worker_id()) or pg_trigger_depth() > 0);
    drop policy if exists own_tasks on work_order_materials;
    create policy own_tasks on work_order_materials as restrictive for select to authenticated
      using (not (select my_own_only()) or is_my_order(order_id));
  end if;
end $$;

grant select, insert, update, delete on routings, routing_steps, stage_time_logs, work_order_materials to authenticated;
grant select on work_order_material_status to authenticated;

do $$
declare t text;
begin
  foreach t in array array['routings', 'routing_steps', 'work_order_materials']
  loop
    execute format('drop trigger if exists %I_audit on %I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on %I for each row execute function audit()', t, t);
  end loop;
end $$;

-- ---------- مسارات جاهزة للبداية (تقدر تعدلها) ----------
do $$
declare r uuid;
  wc jsonb := (select coalesce(jsonb_object_agg(code, id), '{}') from work_centers);
begin
  if exists (select 1 from routings) then return; end if;

  insert into routings (name, product_type, notes, position) values ('وعاء ضغط (ASME)', 'vessel', 'قص، درفلة، تجميع، لحام، فحص NDT واختبار هيدروليكي، صبغ', 1) returning id into r;
  insert into routing_steps (routing_id, position, name, work_center_id, weight_pct, instructions, checklist) values
    (r, 1, 'قص وتحضير الحواف', (wc ->> 'CUT')::uuid, 10, 'طابق رقم الهيت (Heat No.) مع شهادة المادة قبل القص وانقله على القطع.', '{"نقل رقم الهيت","فحص الأبعاد بعد القص","تحضير زاوية الشطف"}'),
    (r, 2, 'درفلة البدن', (wc ->> 'ROLL')::uuid, 12, 'تأكد من القطر الداخلي ومن الاستدارة (Out of roundness) حسب الخريطة.', '{"القطر الداخلي","الاستدارة"}'),
    (r, 3, 'تجميع وتركيب', (wc ->> 'FIT')::uuid, 18, null, '{"اتجاه الفتحات (Orientation)","المسافات حسب الخريطة"}'),
    (r, 4, 'لحام', (wc ->> 'WELD')::uuid, 30, 'اللحام حسب WPS المعتمد وبلحامين مؤهلين. سجل رقم اللحام على كل وصلة.', '{"WPS معتمد","تسجيل أرقام الوصلات","فحص بصري للحام"}'),
    (r, 5, 'جلخ وتشطيب', (wc ->> 'GRIND')::uuid, 8, null, '{}'),
    (r, 6, 'فحص NDT واختبار هيدروليكي', (wc ->> 'TEST')::uuid, 10, 'ضغط الاختبار ومدته حسب الخريطة، بحضور المفتش.', '{"تقرير NDT","ضغط ومدة الاختبار","توقيع المفتش"}'),
    (r, 7, 'سفع وصبغ', (wc ->> 'PAINT')::uuid, 10, null, '{"سماكة الصبغ (DFT)"}'),
    (r, 8, 'تسليم', null, 2, null, '{"لوحة البيانات","الداتا بوك"}');

  insert into routings (name, product_type, notes, position) values ('خزان', 'tank', 'خزان جوي أو أرضي', 2) returning id into r;
  insert into routing_steps (routing_id, position, name, work_center_id, weight_pct, checklist) values
    (r, 1, 'قص', (wc ->> 'CUT')::uuid, 12, '{"فحص الأبعاد بعد القص"}'),
    (r, 2, 'درفلة', (wc ->> 'ROLL')::uuid, 12, '{}'),
    (r, 3, 'تجميع', (wc ->> 'FIT')::uuid, 20, '{}'),
    (r, 4, 'لحام', (wc ->> 'WELD')::uuid, 30, '{"فحص بصري للحام"}'),
    (r, 5, 'اختبار تسريب', (wc ->> 'TEST')::uuid, 8, '{"اختبار ماء أو هواء"}'),
    (r, 6, 'صبغ', (wc ->> 'PAINT')::uuid, 16, '{}'),
    (r, 7, 'تسليم', null, 2, '{}');

  insert into routings (name, product_type, notes, position) values ('هياكل حديدية', 'structure', 'جملونات، أعمدة، جسور', 3) returning id into r;
  insert into routing_steps (routing_id, position, name, work_center_id, weight_pct, checklist) values
    (r, 1, 'قص وتثقيب', (wc ->> 'CUT')::uuid, 20, '{"أماكن الثقوب حسب الخريطة"}'),
    (r, 2, 'تجميع', (wc ->> 'FIT')::uuid, 25, '{"ترقيم القطع (Mark No.)"}'),
    (r, 3, 'لحام', (wc ->> 'WELD')::uuid, 30, '{}'),
    (r, 4, 'سفع وصبغ', (wc ->> 'PAINT')::uuid, 20, '{}'),
    (r, 5, 'تسليم', null, 5, '{}');
end $$;

notify pgrst, 'reload schema';
