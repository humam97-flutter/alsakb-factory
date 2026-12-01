import { SECTIONS, type Role } from "@/lib/perms";

// شبكة الأقسام. الأقسام اللي مستوى الوصول ما يسمح بيها تطلع مطفية
export function PermGrid({ role, checked, base }: { role: Role; checked: Set<string>; base?: Set<string> }) {
  return (
    <div className="perm-grid">
      {SECTIONS.map((g, i) => (
        <fieldset key={i}>
          <legend>{g.title ?? "عام"}</legend>
          {g.items.map((s) => {
            const allowed = role === "manager" || s.role(role);
            const on = role === "manager" || (allowed && checked.has(s.key));
            // تمييز اللي يختلف عن الوظيفة لهذا الموظف بالذات
            const changed = base && allowed && role !== "manager" && base.has(s.key) !== on;
            return (
              <label key={s.key} className={`${allowed ? "" : "off"} ${changed ? "changed" : ""}`} title={allowed ? s.hint : "مستوى الوصول ما يسمح بهذا القسم"}>
                <input type="checkbox" name="perms" value={s.key} defaultChecked={on} disabled={!allowed || role === "manager"} />
                <b style={{ fontWeight: 500 }}>{s.label}</b>
                {!allowed ? <small>غير متاح</small> : changed ? <small>{on ? "مضاف له" : "مشال منه"}</small> : null}
              </label>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
