import type { Metadata } from "next";
import { accountClass } from "@/lib/domain/ledger";
import { sum, toMoneyString, ZERO } from "@/lib/money";
import { requireOnboarded } from "@/lib/server/session";
import { loadFinance } from "@/lib/server/services/overview";
import { PlanView } from "./plan-view";

export const metadata: Metadata = { title: "התוכנית שלי" };

export default async function PlanPage() {
  const ctx = await requireOnboarded();
  const [plan, fin] = await Promise.all([ctx.store.getPlan(), loadFinance(ctx)]);
  const by = (cls: string) => sum(fin.accounts.filter((a) => accountClass(a.type) === cls).map((a) => fin.balances.get(a.id)?.cashBase.plus(fin.balances.get(a.id)?.holdingsCostBase ?? ZERO) ?? ZERO));
  const ef = sum(fin.accounts.filter((a) => /חירום/.test(a.name)).map((a) => fin.balances.get(a.id)?.cashBase ?? ZERO));
  const cc = sum(fin.accounts.filter((a) => a.type === "credit_card").map((a) => fin.balances.get(a.id)?.cashBase.neg() ?? ZERO));
  return (
    <PlanView
      name={fin.profile.displayName}
      plan={plan?.data ?? null}
      generatedAt={plan?.generatedAt ?? null}
      balances={{
        liquid: toMoneyString(by("liquid")),
        emergencyFund: toMoneyString(ef),
        investments: toMoneyString(by("invested")),
        restricted: toMoneyString(by("restricted")),
        debt: toMoneyString(by("debt").neg()),
        creditCardDebt: toMoneyString(cc),
      }}
    />
  );
}
