import type { Metadata } from "next";
import { allocateGoals, projectGoal } from "@/lib/domain/goals";
import { addMonths, endOfMonth, startOfMonth } from "@/lib/domain/periods";
import { monthlyExpensesOf, monthlyIncomeOf } from "@/lib/domain/plan";
import { cashflow } from "@/lib/domain/reports";
import { D, toMoneyString } from "@/lib/money";
import { requireOnboarded } from "@/lib/server/session";
import { computeNetWorth, loadFinance, loadPortfolio } from "@/lib/server/services/overview";
import { GoalsView } from "./goals-view";

export const metadata: Metadata = { title: "היעדים שלי" };

export default async function GoalsPage() {
  const ctx = await requireOnboarded();
  const fin = await loadFinance(ctx);
  const pv = await loadPortfolio(ctx, fin);
  const nw = computeNetWorth(fin, pv);

  // Monthly capacity: average of the last 3 full months; fall back to the onboarding answers.
  const start = startOfMonth(addMonths(fin.today, -3));
  const hist = cashflow(fin, { start, end: endOfMonth(addMonths(fin.today, -1)) });
  const hasHistory = hist.income.gt(0);
  const avgIncome = hasHistory ? hist.income.div(3) : monthlyIncomeOf(fin.profile);
  const avgExpenses = hasHistory ? hist.expenses.div(3) : monthlyExpensesOf(fin.profile);
  const capacity = avgIncome.minus(avgExpenses);

  const projections = fin.goals.map((g) => projectGoal(g, fin.today));
  const balances = new Map(fin.accounts.map((a) => [a.id, fin.balances.get(a.id)?.cashBase ?? D(0)]));
  const plan = allocateGoals(projections, capacity, balances);

  return (
    <GoalsView
      today={fin.today}
      goals={projections.map((p) => ({
        id: p.goal.id,
        name: p.goal.name,
        icon: p.goal.icon,
        horizon: p.goal.horizon,
        priority: p.goal.priority,
        status: p.goal.status,
        targetDate: p.goal.targetDate,
        targetAmount: p.goal.targetAmount,
        target: toMoneyString(p.target),
        current: toMoneyString(p.current),
        remaining: toMoneyString(p.remaining),
        progress: p.progress.toNumber(),
        monthsLeft: p.monthsLeft,
        required: toMoneyString(p.requiredMonthly),
        planned: toMoneyString(p.plannedMonthly),
        gap: toMoneyString(p.gapMonthly),
        expectedCompletion: p.expectedCompletion,
        feasibility: p.feasibility,
        inflationAdjusted: p.goal.inflationAdjusted,
        linkedAccountIds: p.goal.linkedAccountIds,
        suggested: toMoneyString(plan.allocations.find((a) => a.goalId === p.goal.id)?.allocated ?? D(0)),
      }))}
      plan={{ capacity: toMoneyString(plan.capacity), required: toMoneyString(plan.totalRequired), shortfall: toMoneyString(plan.shortfall), conflicts: plan.conflicts }}
      accounts={fin.accounts.filter((a) => ["savings", "checking", "brokerage", "cash", "other_asset"].includes(a.type) && !a.isArchived).map((a) => ({ id: a.id, name: a.name }))}
      sim={{
        income: avgIncome.toDecimalPlaces(0).toString(),
        expenses: avgExpenses.toDecimalPlaces(0).toString(),
        cash: nw.liquid.toDecimalPlaces(0).toString(),
        investments: nw.invested.toDecimalPlaces(0).toString(),
        basedOn: hasHistory ? "ממוצע 3 החודשים האחרונים" : "הנתונים שמסרת בהיכרות",
      }}
    />
  );
}
