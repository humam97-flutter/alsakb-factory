-- أرقام الزبون: رقم طلب الشراء (PO) ورقم خريطته، وربط المستندات بالمشروع
-- ينعاد تشغيله بأمان إذا انطبق جزء منه قبل

alter table work_orders add column if not exists po_no text;        -- رقم طلب الزبون أو أمر الشراء عنده
alter table work_orders add column if not exists drawing_ref text;  -- رقم خريطة الزبون (مثل DWG-204 Rev.B)
alter table projects add column if not exists po_no text;
alter table drawings add column if not exists customer_ref text;    -- رقم الخريطة عند الزبون
alter table documents add column if not exists project_id uuid references projects (id) on delete set null;

create index if not exists work_orders_po on work_orders (po_no) where po_no is not null;
create index if not exists documents_project on documents (project_id) where project_id is not null;
