import { pickDailyInsight } from "@/lib/domain/insights";
import { projectGoal } from "@/lib/domain/goals";
import { monthOverview } from "@/lib/domain/reports";
import { D, toMoneyString } from "@/lib/money";
import { monthlyIncomeOf } from "@/lib/domain/plan";
import { requireOnboarded } from "@/lib/server/session";
import { computeNetWorth, loadFinance, loadPortfolio, refreshInsights } from "@/lib/server/services/overview";
import { netWorthHistory } from "@/lib/server/services/history";
import { greeting, insightView, txViews } from "@/lib/server/views";
import { HomeView } from "./home-view";

export default async function HomePage() {
  const ctx = await requireOnboarded();
  const fin = await loadFinance(ctx);
  const pv = await loadPortfolio(ctx, fin);
  const [nw, history, insights] = await Promise.all([Promise.resolve(computeNetWorth(fin, pv)), netWorthHistory(ctx, fin, pv), refreshInsights(ctx, fin, pv)]);

  const expectedIncome = monthlyIncomeOf(fin.profile);
  const month = monthOverview(fin, fin.today, expectedIncome.gt(0) ? expectedIncome : null);
  const daily = pickDailyInsight(insights, fin.today);
  const goals = fin.goals
    .filter((g) => g.status === "active")
    .map((g) => projectGoal(g, fin.today))
    .sort((a, b) => ({ high: 0, medium: 1, low: 2 })[a.goal.priority] - ({ high: 0, medium: 1, low: 2 })[b.goal.priority])
    .slice(0, 3)
    .map((p) => ({
      id: p.goal.id,
      name: p.goal.name,
      icon: p.goal.icon,
      target: toMoneyString(p.target),
      current: toMoneyString(p.current),
      remaining: toMoneyString(p.remaining),
      progress: p.progress.toNumber(),
      expectedCompletion: p.expectedCompletion,
      requiredMonthly: toMoneyString(p.requiredMonthly),
      feasibility: p.feasibility,
    }));
  const recent = txViews(
    fin.transactions.filter((t) => t.kind !== "investment_opening" && !(t.kind === "balance_adjustment" && t.source === "onboarding")).slice(0, 8),
    fin.accounts,
    fin.categories,
  );
  const drafts = txViews(fin.transactions.filter((t) => t.status === "draft"), fin.accounts, fin.categories);

  return (
    <HomeView
      greeting={greeting()}
      name={fin.profile.displayName}
      demo={ctx.demo}
      netWorth={{
        total: toMoneyString(nw.total),
        checking: toMoneyString(nw.checking),
        savings: toMoneyString(nw.savings),
        investments: toMoneyString(nw.invested),
        restricted: toMoneyString(nw.restricted),
        liabilities: toMoneyString(nw.liabilities),
        change: toMoneyString(history.changeSincePrevMonth),
      }}
      usesCost={history.usesCostForInvestments || pv.summary.missingPrices.length > 0}
      series={history.series}
      month={{
        income: toMoneyString(month.income),
        expenses: toMoneyString(month.expenses),
        saved: toMoneyString(month.saved),
        savingsRate: month.savingsRate ? month.savingsRate.toFixed(4) : null,
        budgetRemaining: month.budgetRemaining ? toMoneyString(month.budgetRemaining) : null,
        budgetTotal: toMoneyString(month.budgetTotal),
        projectedEnd: month.projectedEndBalance ? toMoneyString(month.projectedEndBalance) : null,
        projectedSpending: toMoneyString(month.projectedRemainingSpending),
        expectedIncome: toMoneyString(month.expectedRemainingIncome),
        dayOfMonth: Number(fin.today.slice(8, 10)),
      }}
      goals={goals}
      insight={daily ? insightView(daily, fin.goals) : null}
      recent={recent}
      drafts={drafts}
      hasData={fin.transactions.some((t) => t.source !== "onboarding") || D(nw.total).gt(0)}
    />
  );
}
