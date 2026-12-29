import { TubeTool } from "./tool";

// ترتيب قطع الأنابيب والمقاطع على أطوال البايبات (لماكنة قص الأنابيب أو المنشار)
export default function TubesPage() {
  return (
    <>
      <div className="bar">
        <h2>قص الأنابيب والمقاطع</h2>
        <span className="meta">ترتيب القطع على أطوال البايبات بأقل هدر</span>
      </div>
      <TubeTool />
    </>
  );
}
