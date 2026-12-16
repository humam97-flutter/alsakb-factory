-- المكائن اللي تحتاج هواء مضغوط أو هيدروليك: متطلباتها ومواصفاتها
-- يشغَّل مرة واحدة من SQL Editor بعد 0030 (ينعاد تشغيله بأمان)

-- ---------- الهواء المضغوط ----------
alter table machines add column if not exists needs_air boolean not null default false;
alter table machines add column if not exists air_pressure_bar numeric(6, 1);   -- ضغط الشغل (بار)
alter table machines add column if not exists air_flow_lpm numeric(8, 1);       -- الاستهلاك (لتر/دقيقة)
alter table machines add column if not exists air_source text;                  -- منين يجي: الكمبريسة الرئيسية، كمبريسة خاصة...
alter table machines add column if not exists air_notes text;                   -- فلتر، مجفف، نقاوة الهواء...

-- ---------- الهيدروليك ----------
alter table machines add column if not exists needs_hydraulic boolean not null default false;
alter table machines add column if not exists hyd_pressure_bar numeric(6, 1);   -- ضغط الشغل (بار)
alter table machines add column if not exists hyd_oil_type text;                -- نوع الزيت: ISO VG 46...
alter table machines add column if not exists hyd_tank_l numeric(8, 1);         -- سعة الخزان (لتر)
alter table machines add column if not exists hyd_pump text;                    -- المضخة أو الموتور
alter table machines add column if not exists hyd_notes text;                   -- فلاتر، تبريد...
