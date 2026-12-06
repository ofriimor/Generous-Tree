import { D, Decimal, sum, ZERO } from "@/lib/money";
import { addMonths, monthsBetween } from "./periods";
import type { Goal, GoalHorizon, GoalPriority } from "./types";

/**
 * Goal planning math. Everything here is deterministic and covered by
 * unit tests; the assistant only explains these results.
 */

export const HORIZON_MONTHS: Record<Exclude<GoalHorizon, "custom">, number> = { "6m": 6, "1y": 12, "3y": 36, "5y": 60, "10y": 120 };
export const HORIZON_LABELS: Record<GoalHorizon, string> = {
  "6m": "חצי שנה",
  "1y": "שנה",
  "3y": "3 שנים",
  "5y": "5 שנים",
  "10y": "10 שנים",
  custom: "תאריך מותאם",
};

const monthlyRate = (annual: Decimal.Value) => D(1).plus(annual).pow(D(1).div(12)).minus(1);

/** Target in future money, if the goal is inflation adjusted. */
export function inflatedTarget(target: Decimal.Value, months: number, annualInflation: Decimal.Value): Decimal {
  return D(target).times(D(1).plus(annualInflation).pow(D(months).div(12)));
}

/** Monthly deposit needed to grow `current` to `target` in `months` at an annual return. */
export function requiredMonthly(target: Decimal.Value, current: Decimal.Value, months: number, annualReturn: Decimal.Value = 0): Decimal {
  const t = D(target);
  const c = D(current);
  if (c.gte(t)) return ZERO;
  if (months <= 0) return t.minus(c);
  const i = monthlyRate(annualReturn);
  if (i.isZero()) return t.minus(c).div(months);
  const growth = D(1).plus(i).pow(months);
  const needed = t.minus(c.times(growth));
  if (needed.lte(0)) return ZERO;
  return needed.times(i).div(growth.minus(1));
}

/** Months until `current + monthly deposits` reach `target`. null if never (within 100 years). */
export function monthsToReach(target: Decimal.Value, current: Decimal.Value, monthly: Decimal.Value, annualReturn: Decimal.Value = 0): number | null {
  const t = D(target);
  let bal = D(current);
  if (bal.gte(t)) return 0;
  const m = D(monthly);
  const i = monthlyRate(annualReturn);
  if (m.lte(0) && i.lte(0)) return null;
  for (let n = 1; n <= 1200; n++) {
    bal = bal.times(D(1).plus(i)).plus(m);
    if (bal.gte(t)) return n;
  }
  return null;
}

export type Feasibility = "achieved" | "on_track" | "tight" | "at_risk" | "not_funded";

export const FEASIBILITY_LABELS: Record<Feasibility, string> = {
  achieved: "הושג",
  on_track: "בדרך הנכונה",
  tight: "צמוד",
  at_risk: "דורש התאמה",
  not_funded: "עוד לא התחלנו",
};

export interface GoalProjection {
  goal: Goal;
  current: Decimal;
  target: Decimal;
  remaining: Decimal;
  progress: Decimal;
  monthsLeft: number;
  requiredMonthly: Decimal;
  plannedMonthly: Decimal;
  gapMonthly: Decimal;
  expectedCompletion: string | null;
  feasibility: Feasibility;
}

export interface ProjectionAssumptions {
  annualReturn?: Decimal.Value;
  annualInflation?: Decimal.Value;
}

export function projectGoal(goal: Goal, today: string, assumptions: ProjectionAssumptions = {}): GoalProjection {
  const monthsLeft = Math.max(0, monthsBetween(today, goal.targetDate));
  const target = goal.inflationAdjusted ? inflatedTarget(goal.targetAmount, monthsLeft, assumptions.annualInflation ?? 0.025) : D(goal.targetAmount);
  const current = D(goal.allocatedAmount);
  const remaining = Decimal.max(ZERO, target.minus(current));
  const ret = assumptions.annualReturn ?? 0;
  const req = requiredMonthly(target, current, Math.max(1, monthsLeft), ret);
  const planned = D(goal.monthlyContribution);
  const months = monthsToReach(target, current, planned, ret);
  const expectedCompletion = months === null ? null : addMonths(today, months);
  let feasibility: Feasibility;
  if (current.gte(target)) feasibility = "achieved";
  else if (planned.lte(0)) feasibility = "not_funded";
  else if (planned.gte(req)) feasibility = "on_track";
  else if (planned.gte(req.times(0.85))) feasibility = "tight";
  else feasibility = "at_risk";
  return {
    goal,
    current,
    target,
    remaining,
    progress: target.isZero() ? D(1) : Decimal.min(D(1), current.div(target)),
    monthsLeft,
    requiredMonthly: req,
    plannedMonthly: planned,
    gapMonthly: Decimal.max(ZERO, req.minus(planned)),
    expectedCompletion,
    feasibility,
  };
}

const PRIORITY_ORDER: Record<GoalPriority, number> = { high: 0, medium: 1, low: 2 };

export interface AllocationPlan {
  capacity: Decimal;
  totalRequired: Decimal;
  shortfall: Decimal;
  allocations: { goalId: string; required: Decimal; allocated: Decimal; fullyFunded: boolean }[];
  conflicts: string[];
}

/**
 * Split available monthly savings across goals by priority, then deadline.
 * Also flags the same money being earmarked for more than one goal.
 */
export function allocateGoals(
  projections: GoalProjection[],
  monthlyCapacity: Decimal.Value,
  accountBalances: Map<string, Decimal> = new Map(),
): AllocationPlan {
  const capacity = Decimal.max(ZERO, D(monthlyCapacity));
  const active = projections.filter((p) => p.goal.status === "active" && p.feasibility !== "achieved");
  const sorted = [...active].sort(
    (a, b) => PRIORITY_ORDER[a.goal.priority] - PRIORITY_ORDER[b.goal.priority] || a.goal.targetDate.localeCompare(b.goal.targetDate),
  );
  let left = capacity;
  const allocations = sorted.map((p) => {
    const allocated = Decimal.min(left, p.requiredMonthly);
    left = left.minus(allocated);
    return { goalId: p.goal.id, required: p.requiredMonthly, allocated, fullyFunded: allocated.gte(p.requiredMonthly) };
  });
  const totalRequired = sum(sorted.map((p) => p.requiredMonthly));
  const conflicts: string[] = [];
  if (totalRequired.gt(capacity)) {
    conflicts.push("סך ההפקדות הנדרשות ליעדים גבוה מהחיסכון החודשי הפנוי.");
  }
  // Earmarked savings per linked account must not exceed what is in the account.
  const earmarked = new Map<string, Decimal>();
  for (const p of projections) {
    const ids = p.goal.linkedAccountIds;
    if (!ids.length) continue;
    const share = D(p.goal.allocatedAmount).div(ids.length);
    for (const id of ids) earmarked.set(id, (earmarked.get(id) ?? ZERO).plus(share));
  }
  for (const [id, amount] of earmarked) {
    const bal = accountBalances.get(id);
    if (bal && amount.gt(bal.plus(0.01))) conflicts.push("אותו כסף משויך ליותר מיעד אחד: הסכומים המשויכים גבוהים מהיתרה בחשבון.");
  }
  return { capacity, totalRequired, shortfall: Decimal.max(ZERO, totalRequired.minus(capacity)), allocations, conflicts: [...new Set(conflicts)] };
}

export interface SimulationInput {
  months: number;
  startingCash: Decimal.Value;
  startingInvestments: Decimal.Value;
  monthlyIncome: Decimal.Value;
  monthlyExpenses: Decimal.Value;
  /** Portion of monthly surplus moved into investments each month. */
  monthlyInvestment: Decimal.Value;
  annualReturn: Decimal.Value;
  annualInflation: Decimal.Value;
  annualSalaryGrowth: Decimal.Value;
  /** One-off unexpected expense applied in month `unexpectedMonth`. */
  unexpectedExpense: Decimal.Value;
  unexpectedMonth: number;
}

export interface SimulationPoint {
  month: number;
  cash: Decimal;
  investments: Decimal;
  total: Decimal;
  contributed: Decimal;
}

export function simulate(input: SimulationInput): SimulationPoint[] {
  let cash = D(input.startingCash);
  let inv = D(input.startingInvestments);
  let contributed = cash.plus(inv);
  let income = D(input.monthlyIncome);
  let expenses = D(input.monthlyExpenses);
  const r = monthlyRate(input.annualReturn);
  const points: SimulationPoint[] = [{ month: 0, cash, investments: inv, total: cash.plus(inv), contributed }];
  for (let m = 1; m <= input.months; m++) {
    if (m > 1 && (m - 1) % 12 === 0) {
      income = income.times(D(1).plus(input.annualSalaryGrowth));
      expenses = expenses.times(D(1).plus(input.annualInflation));
    }
    inv = inv.times(D(1).plus(r));
    let surplus = income.minus(expenses);
    if (m === input.unexpectedMonth) surplus = surplus.minus(input.unexpectedExpense);
    const toInvest = surplus.gt(0) ? Decimal.min(surplus, D(input.monthlyInvestment)) : ZERO;
    inv = inv.plus(toInvest);
    cash = cash.plus(surplus.minus(toInvest));
    contributed = contributed.plus(surplus);
    points.push({ month: m, cash, investments: inv, total: cash.plus(inv), contributed });
  }
  return points;
}

export type ScenarioName = "conservative" | "baseline" | "optimistic";
export const SCENARIO_LABELS: Record<ScenarioName, string> = { conservative: "שמרני", baseline: "בסיס", optimistic: "אופטימי" };

/** Three scenarios around the user's own (visible, editable) assumptions. */
export function scenarioSet(input: SimulationInput): Record<ScenarioName, SimulationPoint[]> {
  return {
    conservative: simulate({
      ...input,
      annualReturn: D(input.annualReturn).minus(0.03),
      annualInflation: D(input.annualInflation).plus(0.01),
      monthlyExpenses: D(input.monthlyExpenses).times(1.05),
      annualSalaryGrowth: Decimal.max(ZERO, D(input.annualSalaryGrowth).minus(0.01)),
    }),
    baseline: simulate(input),
    optimistic: simulate({ ...input, annualReturn: D(input.annualReturn).plus(0.02), annualSalaryGrowth: D(input.annualSalaryGrowth).plus(0.01) }),
  };
}

export function monthWhenReached(points: SimulationPoint[], target: Decimal.Value): number | null {
  const t = D(target);
  return points.find((p) => p.total.gte(t))?.month ?? null;
}
