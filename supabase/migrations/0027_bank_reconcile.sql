-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل
-- مطابقة كشف المصرف: سطور الكشف تنرفع من Excel، وكل سطر ينربط بحركة بدفتر الصندوق لنفس الحساب

create table if not exists bank_lines (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references money_accounts (id) on delete cascade,
  day date not null,
  amount numeric(16, 2) not null check (amount <> 0),   -- موجب داخل للحساب، سالب طالع
  description text,
  ref text,
  balance numeric(16, 2),                                -- الرصيد حسب الكشف إذا موجود
  matched_source text,                                   -- نوع الحركة بدفتر الصندوق، أو 'ignored'
  matched_id uuid,
  matched_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);
-- نفس السطر ما ينرفع مرتين لو رفعت نفس الكشف
create unique index if not exists bank_lines_uniq on bank_lines (account_id, day, amount, coalesce(ref, ''), coalesce(description, ''));
create index if not exists bank_lines_open on bank_lines (account_id, day) where matched_source is null;
-- حركة الصندوق تنربط بسطر واحد بس
create unique index if not exists bank_lines_match on bank_lines (matched_source, matched_id) where matched_id is not null;

alter table bank_lines enable row level security;
drop policy if exists bank_lines_all on bank_lines;
create policy bank_lines_all on bank_lines for all using (has_role('manager', 'accountant')) with check (has_role('manager', 'accountant'));
grant select, insert, update, delete on bank_lines to authenticated;

drop trigger if exists bank_lines_audit on bank_lines;
create trigger bank_lines_audit after insert or update or delete on bank_lines for each row execute function audit();
