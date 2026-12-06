import type { Metadata } from "next";
import { addDays, bucketLabel, daysBetween, PERIOD_LABELS, pickGranularity, previousPeriod, resolvePeriod, WEEKDAYS, localDate, inRange, type PeriodKey } from "@/lib/domain/periods";
import { budgetStatuses, cashflow, cashflowSeries, categoryBreakdown, detectRecurring, detectUnusual, essentialSplit, spendingByMonthThird, spendingByWeekday, topMerchants } from "@/lib/domain/reports";
import { toMoneyString, ZERO } from "@/lib/money";
import { requireOnboarded } from "@/lib/server/session";
import { loadFinance, refreshInsights } from "@/lib/server/services/overview";
import { categoryViews, insightView, txViews } from "@/lib/server/views";
import { MoneyView } from "./money-view";

export const metadata: Metadata = { title: "ניהול כסף" };

const KEYS: PeriodKey[] = ["day", "week", "month", "quarter", "year", "all", "custom"];

export default async function MoneyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await requireOnboarded();
  const fin = await loadFinance(ctx);
  const key = (KEYS.includes(sp.period as PeriodKey) ? sp.period : "month") as PeriodKey;
  const earliest = fin.transactions.length ? localDate(fin.transactions[fin.transactions.length - 1]!.occurredAt) : fin.today;
  const custom = sp.from && sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? { start: sp.from, end: sp.to } : undefined;
  const range = resolvePeriod(key, fin.today, { custom, earliest });
  // Compare like with like: while a period is in progress, use the same number of elapsed days of the previous one.
  const fullPrev = key === "all" ? null : previousPeriod(key, range);
  const prev =
    fullPrev && inRange(fin.today, range)
      ? { start: fullPrev.start, end: [addDays(fullPrev.start, daysBetween(range.start, fin.today)), fullPrev.end].sort()[0]! }
      : fullPrev;
  const months = Math.max(1, Math.round((daysBetween(range.start, range.end) + 1) / 30.4));

  const cf = cashflow(fin, range, { today: fin.today });
  const prevCf = prev ? cashflow(fin, prev) : null;
  const slices = categoryBreakdown(fin, range, prev, months);
  const g = pickGranularity(range);
  const series = cashflowSeries(fin, range, g);
  const top = slices.slice(0, 7);
  const stackCats = [...top.map((s) => ({ id: s.categoryId ?? "none", name: s.name, color: s.color })), { id: "__other", name: "אחר", color: "#B8B8AE" }];
  const topIds = new Set(top.map((s) => s.categoryId));
  const bars = series.map((b) => {
    const row: Record<string, number | string> = { key: b.key, label: bucketLabel(b.key, g), income: b.income.toNumber() };
    let other = ZERO;
    for (const [cid, v] of b.byCategory) {
      if (topIds.has(cid)) row[cid ?? "none"] = v.toNumber();
      else other = other.plus(v);
    }
    row.__other = other.toNumber();
    return row;
  });

  const insights = await refreshInsights(ctx, fin, null);
  const recurring = detectRecurring(fin, fin.today);
  const split = essentialSplit(fin, range);
  const periodTx = fin.transactions.filter((t) => inRange(localDate(t.occurredAt), range)).slice(0, 1500);
  const budgets = budgetStatuses(fin, fin.today, fin.today);
  const budgetedIds = new Set(budgets.map((b) => b.budget.categoryId));

  return (
    <MoneyView
      period={key}
      periodLabel={PERIOD_LABELS[key]}
      range={range}
      tab={sp.tab === "transactions" || sp.tab === "budgets" ? sp.tab : "overview"}
      summary={{
        income: toMoneyString(cf.income),
        expenses: toMoneyString(cf.expenses),
        net: toMoneyString(cf.net),
        savingsRate: cf.savingsRate?.toFixed(4) ?? null,
        avgDaily: toMoneyString(cf.avgDailySpending),
        contributions: toMoneyString(cf.investmentContributions),
        largest: cf.largestCategory ? { name: slices.find((s) => s.categoryId === cf.largestCategory!.categoryId)?.name ?? "ללא קטגוריה", amount: toMoneyString(cf.largestCategory.amount) } : null,
        prevIncome: prevCf ? toMoneyString(prevCf.income) : null,
        prevExpenses: prevCf ? toMoneyString(prevCf.expenses) : null,
        prevSavingsRate: prevCf?.savingsRate?.toFixed(4) ?? null,
      }}
      slices={slices.map((s) => ({
        id: s.categoryId ?? "none",
        name: s.name,
        color: s.color,
        icon: s.icon,
        amount: s.amount.toNumber(),
        share: s.share.toNumber(),
        count: s.count,
        budget: s.budget ? s.budget.toNumber() : null,
        budgetUsed: s.budgetUsed ? s.budgetUsed.toNumber() : null,
        change: s.change ? s.change.toNumber() : null,
      }))}
      bars={bars as never}
      stackCats={stackCats}
      merchants={topMerchants(fin, range, 6).map((m) => ({ label: m.name, value: m.total.toNumber(), sub: `${m.count} פעולות` }))}
      weekdays={spendingByWeekday(fin, range).map((v, i) => ({ label: WEEKDAYS[i]!, value: v.toNumber() }))}
      thirds={spendingByMonthThird(fin, range).map((v, i) => ({ label: ["1–10 בחודש", "11–20 בחודש", "21 ועד סוף החודש"][i]!, value: v.toNumber() }))}
      split={{ essential: split.essential.toNumber(), discretionary: split.discretionary.toNumber(), uncategorized: split.uncategorized.toNumber() }}
      recurring={recurring.map((r) => ({ merchant: r.merchant, amount: toMoneyString(r.lastAmount), subscription: r.isSubscription, priceChanged: r.priceChanged, next: r.nextExpected }))}
      unusual={txViews(detectUnusual(fin, range, fin.today), fin.accounts, fin.categories)}
      transactions={txViews(periodTx, fin.accounts, fin.categories)}
      categories={categoryViews(fin.categories)}
      accounts={fin.accounts.filter((a) => !a.isArchived).map((a) => ({ id: a.id, name: a.name, type: a.type }))}
      budgets={budgets.map((b) => ({
        categoryId: b.budget.categoryId,
        name: b.category?.name ?? "",
        icon: b.category?.icon ?? "circle",
        color: b.category?.color ?? "#999",
        amount: toMoneyString(b.amount),
        spent: toMoneyString(b.spent),
        remaining: toMoneyString(b.remaining),
        used: b.used.toNumber(),
        projected: b.projected ? toMoneyString(b.projected) : null,
        previous: toMoneyString(b.previousSpent),
        state: b.state,
      }))}
      unbudgeted={categoryViews(fin.categories).filter((c) => c.kind === "expense" && !c.parentId && !budgetedIds.has(c.id))}
      insights={insights.filter((i) => i.status !== "dismissed" && i.status !== "completed").map((i) => insightView(i, fin.goals))}
    />
  );
}
