import { redirect } from "next/navigation";

// الميزانية العمومية صارت «المركز المالي» من القيود المزدوجة
export default function BalanceSheetPage() {
  redirect("/accounts/ledger?view=bs");
}
