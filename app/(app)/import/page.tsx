import { can, getMe } from "@/lib/auth";
import { SPECS, type Kind } from "@/lib/import-spec";
import { Importer } from "./importer";

// استيراد البيانات الموجودة عند المعمل من Excel: الزبائن، الموردين، العمال، المخزن، الألواح
export default async function ImportPage() {
  const me = await getMe();
  const kinds = (Object.keys(SPECS) as Kind[]).filter((k) => SPECS[k].who(me.role));
  return (
    <>
      <div className="bar"><h2>استيراد من Excel</h2></div>
      <p className="meta" style={{ marginTop: -6 }}>
        إذا عندك قوائم بـ Excel (زبائن، موردين، عمال، مواد المخزن، ألواح الحديد) تقدر تدخلها مرة وحدة بدل ما تكتبها وحدة وحدة.
        نزّل القالب أو استعمل ملفك نفسه، النظام يتعرف على الأعمدة ويفحص كل سطر قبل الحفظ.
      </p>
      {kinds.length ? <Importer kinds={kinds} finance={can.finance(me.role)} /> : <div className="alert">ما عندك صلاحية استيراد أي نوع من البيانات.</div>}
    </>
  );
}
