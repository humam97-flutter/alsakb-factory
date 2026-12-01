// هياكل تحميل تطلع فوراً لما تنضغط صفحة، لحد ما توصل بياناتها من السيرفر.
// كل مجلد بيه page.tsx عنده loading.tsx يستعمل وحدة منها.

const Bar = ({ w, h = 14, style }: { w: number | string; h?: number; style?: React.CSSProperties }) => (
  <div className="sk" style={{ width: w, height: h, ...style }} />
);

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div aria-busy="true" aria-label="جاري التحميل" className="sk-page">
      {children}
    </div>
  );
}

// صفحة قائمة: أزرار فوك وجدول
export function ListSkeleton() {
  return (
    <Shell>
      <div className="row" style={{ marginBottom: 14 }}>
        <Bar w={260} h={36} />
        <Bar w={96} h={36} style={{ marginInlineStart: "auto" }} />
      </div>
      <div className="tbl" style={{ padding: 14 }}>
        <Bar w="100%" h={18} style={{ marginBottom: 16, opacity: 0.7 }} />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="row" style={{ gap: 14, flexWrap: "nowrap", marginBottom: 12 }}>
            <Bar w="12%" />
            <Bar w={`${30 + ((i * 17) % 25)}%`} />
            <Bar w="18%" />
            <Bar w="14%" style={{ marginInlineStart: "auto" }} />
          </div>
        ))}
      </div>
    </Shell>
  );
}

// صفحة سجل واحد: عنوان، بطاقات أرقام، وجدول
export function DetailSkeleton() {
  return (
    <Shell>
      <Bar w={240} h={26} style={{ marginBottom: 8 }} />
      <Bar w={160} style={{ marginBottom: 18 }} />
      <div className="kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="sk" style={{ height: 76 }} />
        ))}
      </div>
      <div className="sk" style={{ height: 240 }} />
    </Shell>
  );
}

// نموذج إضافة أو تعديل
export function FormSkeleton() {
  return (
    <Shell>
      <Bar w={220} h={26} style={{ marginBottom: 18 }} />
      <div className="tbl" style={{ padding: 18, maxWidth: 760 }}>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} style={{ marginBottom: 16 }}>
            <Bar w={110} h={12} style={{ marginBottom: 8 }} />
            <Bar w="100%" h={38} />
          </div>
        ))}
        <Bar w={120} h={38} />
      </div>
    </Shell>
  );
}
