import "server-only";
import { z } from "zod";
import { monthsToReach, projectGoal, requiredMonthly, simulate } from "@/lib/domain/goals";
import { localDate, previousPeriod, resolvePeriod, startOfMonth, endOfMonth, addMonths, type PeriodKey } from "@/lib/domain/periods";
import { allocationBy } from "@/lib/domain/portfolio";
import { budgetStatuses, cashflow, categoryBreakdown, detectRecurring } from "@/lib/domain/reports";
import { D, Decimal } from "@/lib/money";
import type { Finance, PortfolioView } from "../services/overview";
import { computeNetWorth } from "../services/overview";
import type { ToolDef } from "./provider";

/**
 * Typed, read-only tools the assistant can call. Each tool runs
 * deterministic code over the user's own ledger. Numbers are returned as
 * strings rounded for display; the LLM explains them but never computes them.
 */

const r = (d: Decimal) => d.toDecimalPlaces(0).toString();
const pct = (d: Decimal | null) => (d === null ? null : `${d.times(100).toDecimalPlaces(1).toString()}%`);

export interface ToolContext {
  fin: Finance;
  pv: PortfolioView;
}

export interface Proposal {
  id: string;
  type: "set_budget" | "set_goal_contribution";
  label: string;
  categoryId?: string;
  goalId?: string;
  amount: string;
}

interface ToolSpec<S extends z.ZodTypeAny> {
  description: string;
  schema: S;
  run: (args: z.infer<S>, ctx: ToolContext, proposals: Proposal[]) => unknown;
}

const dateRange = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const rangeOf = (a: { from?: string; to?: string }, today: string) => ({ start: a.from ?? startOfMonth(today), end: a.to ?? today });

function catName(ctx: ToolContext, id: string | null) {
  return ctx.fin.categories.find((c) => c.id === id)?.name ?? "ללא קטגוריה";
}

function spec<S extends z.ZodTypeAny>(s: ToolSpec<S>) {
  return s;
}

export const TOOLS = {
  get_financial_summary: spec({
    description: "Net worth, balances by type, and this month's income, expenses and savings rate.",
    schema: z.object({}),
    run: (_a, ctx) => {
      const nw = computeNetWorth(ctx.fin, ctx.pv);
      const month = cashflow(ctx.fin, { start: startOfMonth(ctx.fin.today), end: endOfMonth(ctx.fin.today) }, { today: ctx.fin.today });
      return {
        currency: "ILS",
        net_worth: r(nw.total),
        checking: r(nw.checking),
        savings: r(nw.savings),
        investments: r(nw.invested),
        long_term_restricted: r(nw.restricted),
        liabilities: r(nw.liabilities),
        this_month: { income: r(month.income), expenses: r(month.expenses), saved: r(month.net), savings_rate: pct(month.savingsRate), days_elapsed: month.days },
      };
    },
  }),
  get_transactions: spec({
    description: "List transactions in a date range, optionally filtered by category name or merchant text. Max 40.",
    schema: dateRange.extend({ category: z.string().max(40).optional(), merchant: z.string().max(60).optional(), limit: z.number().int().min(1).max(40).default(20) }),
    run: (a, ctx) => {
      const range = rangeOf(a, ctx.fin.today);
      const list = ctx.fin.transactions
        .filter((t) => t.status === "posted" && (t.kind === "expense" || t.kind === "income" || t.kind === "refund"))
        .filter((t) => {
          const d = localDate(t.occurredAt);
          return d >= range.start && d <= range.end;
        })
        .filter((t) => !a.category || catName(ctx, t.categoryId).includes(a.category))
        .filter((t) => !a.merchant || (t.merchant ?? "").toLowerCase().includes(a.merchant.toLowerCase()))
        .slice(0, a.limit);
      return list.map((t) => ({ date: localDate(t.occurredAt), kind: t.kind, merchant: t.merchant, category: catName(ctx, t.categoryId), amount_ils: r(D(t.amount).times(t.fxRate)) }));
    },
  }),
  get_category_spending: spec({
    description: "Spending per category in a date range (default: this month), with share of total and budget use.",
    schema: dateRange,
    run: (a, ctx) =>
      categoryBreakdown(ctx.fin, rangeOf(a, ctx.fin.today), null).map((s) => ({ category: s.name, amount: r(s.amount), share: pct(s.share), transactions: s.count, budget_used: pct(s.budgetUsed) })),
  }),
  compare_periods: spec({
    description: "Compare spending by category between the current period and the previous equivalent period.",
    schema: z.object({ period: z.enum(["week", "month", "quarter", "year"]).default("month"), category: z.string().max(40).optional() }),
    run: (a, ctx) => {
      const cur = resolvePeriod(a.period as PeriodKey, ctx.fin.today);
      const prev = previousPeriod(a.period as PeriodKey, cur);
      const curCf = cashflow(ctx.fin, cur, { today: ctx.fin.today });
      const prevCf = cashflow(ctx.fin, prev);
      const slices = categoryBreakdown(ctx.fin, cur, prev).filter((s) => !a.category || s.name.includes(a.category));
      return {
        current: { from: cur.start, to: cur.end, expenses: r(curCf.expenses), income: r(curCf.income), note: "התקופה הנוכחית עוד לא הסתיימה" },
        previous: { from: prev.start, to: prev.end, expenses: r(prevCf.expenses), income: r(prevCf.income) },
        categories: slices.map((s) => ({ category: s.name, current: r(s.amount), previous: r(s.previous), change: pct(s.change) })),
      };
    },
  }),
  get_budget_status: spec({
    description: "Budget status for this month per category: budget, spent, remaining, projected month-end.",
    schema: z.object({}),
    run: (_a, ctx) =>
      budgetStatuses(ctx.fin, ctx.fin.today, ctx.fin.today).map((b) => ({
        category: b.category?.name,
        budget: r(b.amount),
        spent: r(b.spent),
        remaining: r(b.remaining),
        used: pct(b.used),
        projected_month_end: b.projected ? r(b.projected) : null,
        state: b.state,
      })),
  }),
  get_portfolio_summary: spec({
    description: "Investment portfolio: value, cost, returns, holdings with weights, allocation by type and currency.",
    schema: z.object({}),
    run: (_a, ctx) => {
      const s = ctx.pv.summary;
      return {
        market_data_connected: ctx.pv.marketConnected,
        holdings_without_price: s.missingPrices,
        value: r(s.marketValueBase),
        invested_cost: r(s.costBase),
        unrealized: r(s.unrealizedBase),
        realized: r(s.realizedBase),
        dividends: r(s.dividendsBase),
        total_return_pct: pct(s.totalReturnPct),
        holdings: s.holdings.map((h) => ({ symbol: h.symbol, name: h.security?.name, type: h.security?.type, weight: pct(h.weight), value_ils: r(h.marketValueBase), return_pct: pct(h.unrealizedPct) })),
        by_type: allocationBy(s, "type").map((x) => ({ type: x.label, weight: pct(x.weight) })),
        by_currency: allocationBy(s, "currency").map((x) => ({ currency: x.label, weight: pct(x.weight) })),
      };
    },
  }),
  get_goal_progress: spec({
    description: "All goals with progress, required monthly contribution, planned contribution, expected completion and feasibility.",
    schema: z.object({}),
    run: (_a, ctx) =>
      ctx.fin.goals.map((g) => {
        const p = projectGoal(g, ctx.fin.today);
        return {
          goal_id: g.id,
          name: g.name,
          target: r(p.target),
          saved: r(p.current),
          progress: pct(p.progress),
          target_date: g.targetDate,
          required_monthly: r(p.requiredMonthly),
          planned_monthly: r(p.plannedMonthly),
          expected_completion: p.expectedCompletion,
          feasibility: p.feasibility,
        };
      }),
  }),
  calculate_goal_projection: spec({
    description: "How much to save monthly to reach a target amount in N months, or how long a monthly amount takes. Optional assumed annual return (hypothetical).",
    schema: z.object({
      target_amount: z.number().positive(),
      current_amount: z.number().min(0).default(0),
      months: z.number().int().min(1).max(600).optional(),
      monthly_amount: z.number().min(0).optional(),
      assumed_annual_return: z.number().min(-0.5).max(0.3).default(0),
    }),
    run: (a) => ({
      required_monthly: a.months ? r(requiredMonthly(a.target_amount, a.current_amount, a.months, a.assumed_annual_return)) : null,
      months_needed: a.monthly_amount !== undefined ? monthsToReach(a.target_amount, a.current_amount, a.monthly_amount, a.assumed_annual_return) : null,
      assumption_note: a.assumed_annual_return ? "התשואה היא הנחה היפותטית בלבד ואינה מובטחת" : "ללא תשואה",
    }),
  }),
  simulate_financial_scenario: spec({
    description: "Project total savings over N months under changes to monthly savings, income or expenses (hypothetical).",
    schema: z.object({
      months: z.number().int().min(1).max(360).default(12),
      extra_monthly_savings: z.number().default(0),
      monthly_income_change: z.number().default(0),
      monthly_expense_change: z.number().default(0),
      assumed_annual_return: z.number().min(-0.5).max(0.3).default(0),
    }),
    run: (a, ctx) => {
      const hist = cashflow(ctx.fin, { start: startOfMonth(addMonths(ctx.fin.today, -3)), end: endOfMonth(addMonths(ctx.fin.today, -1)) });
      const months = Math.max(1, Math.round(hist.days / 30));
      const income = hist.income.div(months);
      const expenses = hist.expenses.div(months);
      const base = simulate({
        months: a.months,
        startingCash: 0,
        startingInvestments: 0,
        monthlyIncome: income,
        monthlyExpenses: expenses,
        monthlyInvestment: 0,
        annualReturn: 0,
        annualInflation: 0,
        annualSalaryGrowth: 0,
        unexpectedExpense: 0,
        unexpectedMonth: 0,
      });
      const changed = simulate({
        months: a.months,
        startingCash: 0,
        startingInvestments: 0,
        monthlyIncome: income.plus(a.monthly_income_change),
        monthlyExpenses: expenses.plus(a.monthly_expense_change).minus(a.extra_monthly_savings),
        monthlyInvestment: a.assumed_annual_return ? 1e12 : 0,
        annualReturn: a.assumed_annual_return,
        annualInflation: 0,
        annualSalaryGrowth: 0,
        unexpectedExpense: 0,
        unexpectedMonth: 0,
      });
      return {
        based_on: "ממוצע שלושת החודשים האחרונים",
        avg_monthly_income: r(income),
        avg_monthly_expenses: r(expenses),
        saved_after_period_current_path: r(base.at(-1)!.total),
        saved_after_period_with_change: r(changed.at(-1)!.total),
        difference: r(changed.at(-1)!.total.minus(base.at(-1)!.total)),
        hypothetical: true,
      };
    },
  }),
  detect_recurring_expenses: spec({
    description: "Recurring monthly payments and subscriptions detected in the ledger.",
    schema: z.object({}),
    run: (_a, ctx) =>
      detectRecurring(ctx.fin, ctx.fin.today).map((x) => ({
        merchant: x.merchant,
        average: r(x.averageAmount),
        last: r(x.lastAmount),
        price_changed: x.priceChanged,
        subscription: x.isSubscription,
        next_expected: x.nextExpected,
      })),
  }),
  calculate_cash_flow: spec({
    description: "Monthly income, expenses and net cash flow for the last N full months plus the current month.",
    schema: z.object({ months: z.number().int().min(1).max(24).default(6) }),
    run: (a, ctx) => {
      const out = [];
      for (let i = a.months; i >= 0; i--) {
        const s = startOfMonth(addMonths(ctx.fin.today, -i));
        const cf = cashflow(ctx.fin, { start: s, end: endOfMonth(s) }, { today: ctx.fin.today });
        out.push({ month: s.slice(0, 7), income: r(cf.income), expenses: r(cf.expenses), net: r(cf.net), savings_rate: pct(cf.savingsRate), partial: i === 0 });
      }
      return out;
    },
  }),
  propose_budget_change: spec({
    description: "Propose setting a monthly budget for a category. The user must confirm in the UI; nothing changes until they do.",
    schema: z.object({ category: z.string().max(40), amount: z.number().min(0).max(1_000_000) }),
    run: (a, ctx, proposals) => {
      const c = ctx.fin.categories.find((x) => x.kind === "expense" && (x.name === a.category || x.name.includes(a.category)));
      if (!c) return { ok: false, error: "קטגוריה לא נמצאה" };
      proposals.push({ id: crypto.randomUUID(), type: "set_budget", label: `תקציב חודשי ל${c.name}: ${Math.round(a.amount)} ₪`, categoryId: c.id, amount: String(Math.round(a.amount)) });
      return { ok: true, pending_user_confirmation: true };
    },
  }),
  propose_goal_contribution: spec({
    description: "Propose changing the planned monthly contribution of a goal. Requires user confirmation in the UI.",
    schema: z.object({ goal_id: z.string(), monthly_amount: z.number().min(0).max(1_000_000) }),
    run: (a, ctx, proposals) => {
      const g = ctx.fin.goals.find((x) => x.id === a.goal_id);
      if (!g) return { ok: false, error: "יעד לא נמצא" };
      proposals.push({ id: crypto.randomUUID(), type: "set_goal_contribution", label: `הפקדה חודשית ל"${g.name}": ${Math.round(a.monthly_amount)} ₪`, goalId: g.id, amount: String(Math.round(a.monthly_amount)) });
      return { ok: true, pending_user_confirmation: true };
    },
  }),
} as const;

export type ToolName = keyof typeof TOOLS;

export function toolDefs(): ToolDef[] {
  return Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, input_schema: z.toJSONSchema(t.schema) as Record<string, unknown> }));
}

export function runTool(name: string, input: unknown, ctx: ToolContext, proposals: Proposal[]): unknown {
  const t = (TOOLS as Record<string, ToolSpec<z.ZodTypeAny>>)[name];
  if (!t) return { error: "unknown tool" };
  const parsed = t.schema.safeParse(input ?? {});
  if (!parsed.success) return { error: "invalid input", details: parsed.error.issues.map((i) => i.message).slice(0, 3) };
  try {
    return t.run(parsed.data, ctx, proposals);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "tool failed" };
  }
}

