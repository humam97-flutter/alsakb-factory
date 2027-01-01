import { REQUEST_STATUS } from "@/lib/labels";
import { setRequestStatus } from "../actions";

// أزرار حالة طلب الشراء: كل زر بفورم مستقل وقيمته بحقل مخفي،
// حتى الحالة توصل دائماً للسيرفر (قبل كانت تعتمد على اسم الزر المضغوط وأحياناً توصل فارغة)
export function RequestStatusButtons({ id, status, back }: { id: string; status: string; back?: string }) {
  return (
    <div className="seg" role="group" aria-label="الحالة">
      {Object.entries(REQUEST_STATUS).map(([k, v]) => (
        <form key={k} action={setRequestStatus}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value={k} />
          {back && <input type="hidden" name="back" value={back} />}
          <button type="submit" className={`tone-${v.tone}`} aria-pressed={status === k}>{v.label}</button>
        </form>
      ))}
    </div>
  );
}
