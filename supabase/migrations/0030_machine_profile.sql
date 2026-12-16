-- بروفايل الماكنة: بيانات أكثر وصورة، أجزاؤها، سجل تبديل القطع، ساعات وأيام العمل، ووقت التوقف
-- يشغَّل مرة واحدة من SQL Editor بعد 0029 (ينعاد تشغيله بأمان)

-- ---------- بيانات الماكنة ----------
alter table machines add column if not exists brand text;               -- الشركة المصنعة
alter table machines add column if not exists model text;
alter table machines add column if not exists serial_no text;
alter table machines add column if not exists year_made smallint;
alter table machines add column if not exists supplier text;            -- الوكيل أو المورد
alter table machines add column if not exists photo_path text;          -- مسار الصورة بحاوية machines
alter table machines add column if not exists hours_base numeric(12, 1) not null default 0;  -- قراءة العداد يوم بدينا التسجيل
alter table machines add column if not exists hours_day numeric(4, 1) not null default 8;    -- ساعات الشغل المعتادة باليوم

-- وقت التوقف بسبب العطل أو الصيانة (ساعات)
alter table maintenance add column if not exists downtime_hours numeric(8, 1);

-- ---------- أجزاء الماكنة ----------
create table if not exists machine_parts (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references machines (id) on delete cascade,
  name text not null,
  part_no text,                                   -- رقم القطعة (Part Number)
  maker text,                                     -- الشركة المصنعة للقطعة
  spec text,                                      -- المواصفات والتفاصيل
  qty numeric(10, 2) not null default 1,
  life_hours numeric(10, 1),                      -- عمرها المتوقع بالساعات (اختياري؛ إذا فارغ نحسبه من السجل)
  life_days int,                                  -- أو بالأيام
  material_id uuid references materials (id) on delete set null,   -- نفس القطعة بالمخزن
  installed_on date,                              -- آخر تركيب
  installed_hours numeric(12, 1),                 -- عداد الماكنة يوم التركيب
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
);
create index if not exists machine_parts_machine on machine_parts (machine_id);

-- ---------- سجل تبديل القطع ----------
create table if not exists part_changes (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references machine_parts (id) on delete cascade,
  machine_id uuid not null references machines (id) on delete cascade,
  day date not null default current_date,
  hours_at numeric(12, 1),                        -- عداد الماكنة وقت التبديل
  reason text not null default 'wear' check (reason in ('wear', 'broken', 'periodic', 'upgrade')),
  maintenance_id uuid references maintenance (id) on delete set null,
  done_by text,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
create index if not exists part_changes_part on part_changes (part_id, day);
create index if not exists part_changes_machine on part_changes (machine_id, day desc);

-- آخر تبديل يصير هو «التركيب الحالي» للقطعة
create or replace function part_changes_sync() returns trigger language plpgsql as $$
declare pid uuid := coalesce(new.part_id, old.part_id);
begin
  update machine_parts p set installed_on = c.day, installed_hours = c.hours_at
  from (select day, hours_at from part_changes where part_id = pid order by day desc, created_at desc limit 1) c
  where p.id = pid;
  return null;
end $$;
drop trigger if exists part_changes_sync on part_changes;
create trigger part_changes_sync after insert or update or delete on part_changes
  for each row execute function part_changes_sync();

-- ---------- ساعات وأيام العمل ----------
create table if not exists machine_hours (
  machine_id uuid not null references machines (id) on delete cascade,
  day date not null,
  hours numeric(4, 1) not null check (hours > 0 and hours <= 24),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  primary key (machine_id, day)
);
create index if not exists machine_hours_day on machine_hours (day desc);

-- العداد الحالي = قراءة البداية + مجموع الساعات المسجلة
create or replace view machine_usage with (security_invoker = true) as
select m.id as machine_id,
  m.hours_base + coalesce(sum(h.hours), 0) as hours_total,
  count(h.day) as days_total,
  coalesce(sum(h.hours) filter (where h.day > current_date - 30), 0) as hours_30,
  count(h.day) filter (where h.day > current_date - 30) as days_30,
  max(h.day) as last_day
from machines m left join machine_hours h on h.machine_id = m.id
group by m.id;
grant select on machine_usage to authenticated;

-- ---------- touch و audit ----------
drop trigger if exists machine_parts_touch on machine_parts;
create trigger machine_parts_touch before insert or update on machine_parts for each row execute function touch_updated();
drop trigger if exists machine_parts_audit on machine_parts;
create trigger machine_parts_audit after insert or update or delete on machine_parts for each row execute function audit();
drop trigger if exists part_changes_audit on part_changes;
create trigger part_changes_audit after insert or update or delete on part_changes for each row execute function audit();

-- ---------- الصلاحيات ----------
alter table machine_parts enable row level security;
alter table part_changes enable row level security;
alter table machine_hours enable row level security;

drop policy if exists machine_parts_read on machine_parts;
drop policy if exists machine_parts_write on machine_parts;
create policy machine_parts_read on machine_parts for select using (current_role_name() is not null);
create policy machine_parts_write on machine_parts for all using (has_role('manager', 'production')) with check (has_role('manager', 'production'));

drop policy if exists part_changes_read on part_changes;
drop policy if exists part_changes_write on part_changes;
create policy part_changes_read on part_changes for select using (current_role_name() is not null);
create policy part_changes_write on part_changes for all using (has_role('manager', 'production')) with check (has_role('manager', 'production'));

-- المشغل يسجل ساعات ماكنته
drop policy if exists machine_hours_read on machine_hours;
drop policy if exists machine_hours_write on machine_hours;
create policy machine_hours_read on machine_hours for select using (current_role_name() is not null);
create policy machine_hours_write on machine_hours for all using (has_role('manager', 'production', 'operator')) with check (has_role('manager', 'production', 'operator'));

-- «مهامه فقط» ما يشوف هاي البيانات (مثل خطط الصيانة)
do $$
declare t text;
begin
  if to_regprocedure('my_own_only()') is null then return; end if;
  foreach t in array array['machine_parts', 'part_changes', 'machine_hours'] loop
    execute format('drop policy if exists own_tasks on %I', t);
    execute format('create policy own_tasks on %I as restrictive for select to authenticated using (not (select my_own_only()) or pg_trigger_depth() > 0)', t);
  end loop;
end $$;

-- ---------- حاوية صور المكائن ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('machines', 'machines', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

drop policy if exists machines_bucket_read on storage.objects;
drop policy if exists machines_bucket_insert on storage.objects;
drop policy if exists machines_bucket_delete on storage.objects;
create policy machines_bucket_read on storage.objects for select to authenticated
  using (bucket_id = 'machines' and public.current_role_name() is not null);
create policy machines_bucket_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'machines' and public.has_role('manager', 'production'));
create policy machines_bucket_delete on storage.objects for delete to authenticated
  using (bucket_id = 'machines' and public.has_role('manager', 'production'));
