import { describe, expect, it } from "vitest";
import { allocateGoals, monthsToReach, projectGoal, requiredMonthly, scenarioSet, simulate } from "@/lib/domain/goals";
import { previousPeriod, resolvePeriod, bucketKey, localDate } from "@/lib/domain/periods";
import { generatePlan } from "@/lib/domain/plan";
import { budgetStatuses, cashflow, categoryBreakdown, detectRecurring } from "@/lib/domain/reports";
import { rebuildLedger } from "@/lib/domain/post";
import type { Category, FinancialProfile, Goal } from "@/lib/domain/types";
import { D } from "@/lib/money";
import { account, id, tx, USER } from "./helpers";

const goal = (over: Partial<Goal>): Goal => ({
  id: id(),
  userId: USER,
  name: "יעד",
  icon: "target",
  targetAmount: "12000",
  targetDate: "2027-12-01",
  horizon: "1y",
  priority: "medium",
  monthlyContribution: "1000",
  allocatedAmount: "0",
  linkedAccountIds: [],
  inflationAdjusted: false,
  status: "active",
  createdAt: "2026-12-01T00:00:00Z",
  ...over,
});

describe("goal math", () => {
  it("required monthly without returns is linear", () => {
    expect(requiredMonthly(12000, 0, 12).toString()).toBe("1000");
    expect(requiredMonthly(12000, 6000, 12).toString()).toBe("500");
    expect(requiredMonthly(1000, 2000, 12).toString()).toBe("0");
  });

  it("required monthly with returns is lower and round-trips through monthsToReach", () => {
    const pmt = requiredMonthly(300000, 50000, 36, 0.05);
    expect(pmt.lt(D(250000).div(36))).toBe(true);
    expect(monthsToReach(300000, 50000, pmt.plus(0.01), 0.05)).toBe(36);
  });

  it("monthsToReach returns null when unreachable", () => {
    expect(monthsToReach(1000, 0, 0, 0)).toBeNull();
  });

  it("projects feasibility", () => {
    const today = "2026-12-01";
    expect(projectGoal(goal({ monthlyContribution: "1000" }), today).feasibility).toBe("on_track");
    expect(projectGoal(goal({ monthlyContribution: "900" }), today).feasibility).toBe("tight");
    expect(projectGoal(goal({ monthlyContribution: "300" }), today).feasibility).toBe("at_risk");
    expect(projectGoal(goal({ allocatedAmount: "12000" }), today).feasibility).toBe("achieved");
  });

  it("allocates by priority and flags conflicts", () => {
    const today = "2026-12-01";
    const a = projectGoal(goal({ priority: "high", name: "A" }), today);
    const b = projectGoal(goal({ priority: "low", name: "B" }), today);
    const plan = allocateGoals([b, a], 1500);
    expect(plan.allocations[0]!.goalId).toBe(a.goal.id);
    expect(plan.allocations[0]!.fullyFunded).toBe(true);
    expect(plan.allocations[1]!.allocated.toString()).toBe("500");
    expect(plan.shortfall.toString()).toBe("500");
    expect(plan.conflicts.length).toBe(1);
  });

  it("detects the same savings allocated to two goals", () => {
    const today = "2026-12-01";
    const g1 = projectGoal(goal({ allocatedAmount: "8000", linkedAccountIds: ["acc1"] }), today);
    const g2 = projectGoal(goal({ allocatedAmount: "8000", linkedAccountIds: ["acc1"] }), today);
    const plan = allocateGoals([g1, g2], 100000, new Map([["acc1", D(10000)]]));
    expect(plan.conflicts.some((c) => c.includes("יותר מיעד אחד"))).toBe(true);
  });

  it("simulation is deterministic and scenarios are ordered", () => {
    const input = {
      months: 36,
      startingCash: 10000,
      startingInvestments: 20000,
      monthlyIncome: 15000,
      monthlyExpenses: 11000,
      monthlyInvestment: 2000,
      annualReturn: 0.06,
      annualInflation: 0.03,
      annualSalaryGrowth: 0.03,
      unexpectedExpense: 5000,
      unexpectedMonth: 6,
    };
    const a = simulate(input);
    const b = simulate(input);
    expect(a[36]!.total.toString()).toBe(b[36]!.total.toString());
    const s = scenarioSet(input);
    expect(s.conservative[36]!.total.lt(s.baseline[36]!.total)).toBe(true);
    expect(s.optimistic[36]!.total.gt(s.baseline[36]!.total)).toBe(true);
    // No returns, no growth: total = start + months * surplus - unexpected.
    const flat = simulate({ ...input, annualReturn: 0, annualInflation: 0, annualSalaryGrowth: 0 });
    expect(flat[36]!.total.toString()).toBe(String(30000 + 36 * 4000 - 5000));
  });
});

describe("periods", () => {
  it("resolves calendar periods with Sunday weeks", () => {
    expect(resolvePeriod("week", "2026-12-09")).toEqual({ start: "2026-12-06", end: "2026-12-12" });
    expect(resolvePeriod("quarter", "2026-11-15")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    expect(previousPeriod("month", { start: "2026-03-01", end: "2026-03-31" })).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(bucketKey("2026-12-09", "week")).toBe("2026-12-06");
  });

  it("uses Israel local time for day boundaries", () => {
    // 23:30 UTC on Dec 5 is already Dec 6 in Israel.
    expect(localDate("2026-12-05T23:30:00Z")).toBe("2026-12-06");
  });
});

describe("reports", () => {
  const checking = account("checking");
  const cats: Category[] = [
    { id: "food", userId: USER, name: "אוכל ומסעדות", icon: "utensils", color: "#BC7265", kind: "expense", isEssential: false, parentId: null, sortOrder: 0, isArchived: false },
    { id: "subs", userId: USER, name: "מנויים", icon: "repeat", color: "#97ACC8", kind: "expense", isEssential: false, parentId: null, sortOrder: 1, isArchived: false },
  ];
  const txs = [
    tx({ kind: "income", amount: "10000", accountId: checking.id, occurredAt: "2026-11-01T08:00:00Z" }),
    tx({ kind: "expense", amount: "400", accountId: checking.id, categoryId: "food", occurredAt: "2026-11-03T08:00:00Z" }),
    tx({ kind: "expense", amount: "600", accountId: checking.id, categoryId: "food", occurredAt: "2026-11-20T08:00:00Z" }),
    tx({ kind: "expense", amount: "200", accountId: checking.id, categoryId: "food", occurredAt: "2026-10-20T08:00:00Z" }),
    ...["2026-08-05", "2026-09-05", "2026-10-05", "2026-11-05"].map((d) =>
      tx({ kind: "expense", amount: "49.90", merchant: "Netflix.com", accountId: checking.id, categoryId: "subs", occurredAt: `${d}T08:00:00Z` }),
    ),
  ];
  const data = { accounts: [checking], transactions: txs, entries: rebuildLedger([checking], txs, id), categories: cats, budgets: [{ id: "b1", userId: USER, categoryId: "food", amount: "1200", month: null }] };

  it("cashflow and savings rate", () => {
    const cf = cashflow(data, { start: "2026-11-01", end: "2026-11-30" });
    expect(cf.income.toString()).toBe("10000");
    expect(cf.expenses.toString()).toBe("1049.9");
    expect(cf.savingsRate!.toFixed(4)).toBe("0.8950");
  });

  it("category breakdown compares to previous period", () => {
    const slices = categoryBreakdown(data, { start: "2026-11-01", end: "2026-11-30" }, { start: "2026-10-01", end: "2026-10-31" });
    const food = slices.find((s) => s.categoryId === "food")!;
    expect(food.amount.toString()).toBe("1000");
    expect(food.count).toBe(2);
    expect(food.change!.toString()).toBe("4");
    expect(food.budgetUsed!.toFixed(4)).toBe("0.8333");
  });

  it("budget status projects month-end spending", () => {
    const [b] = budgetStatuses(data, "2026-11-20", "2026-11-20");
    expect(b!.spent.toString()).toBe("1000");
    expect(b!.state).toBe("approaching");
    expect(b!.projected!.toString()).toBe("1500");
  });

  it("detects recurring subscriptions", () => {
    const rec = detectRecurring(data, "2026-11-30");
    expect(rec).toHaveLength(1);
    expect(rec[0]!.isSubscription).toBe(true);
    expect(rec[0]!.occurrences).toBe(4);
  });
});

describe("financial plan", () => {
  const profile: FinancialProfile = {
    userId: USER,
    displayName: "נועה",
    age: 29,
    employment: "employee",
    preferredCurrency: "ILS",
    grammaticalGender: "f",
    situation: null,
    improvementAreas: [],
    income: { salary: "14000", additional: null, freelance: "1000", support: null, irregular: null, isVariable: false, expectedChange: "same" },
    expenses: { housing: "4500", groceries: "1500", restaurants: "1500", shopping: "1000", entertainment: "800", subscriptions: "200" },
    personality: { riskTolerance: 3, knowledge: 3, spendingStyle: "balanced", stress: 2, savingDiscipline: 3, investmentExperience: "some", enjoyVsSave: 50 },
    onboardingCompletedAt: null,
    privacyMode: false,
    aiEnabled: true,
    insightPreferences: {},
  };

  it("computes plan numbers with explanations", () => {
    const plan = generatePlan(profile, { liquid: "10000", emergencyFund: "5000", investments: "0", restricted: "0", debt: "0", creditCardDebt: "0" }, [], "2026-12-06");
    expect(plan.monthlyIncome.value).toBe("15000.00");
    expect(plan.monthlyExpenses.value).toBe("9500.00");
    expect(plan.disposable.value).toBe("5500.00");
    expect(plan.recommendedSavingsRate.value).toBe("0.20");
    expect(plan.emergencyFund.months).toBe(3);
    expect(plan.emergencyFund.target).toBe("18000.00");
    expect(plan.allocations.length).toBeGreaterThan(0);
    for (const line of [plan.netWorth, plan.disposable, plan.monthlyIncome]) expect(line.explanation.length).toBeGreaterThan(5);
  });

  it("variable income raises the emergency fund to 6 months", () => {
    const plan = generatePlan({ ...profile, income: { ...profile.income, isVariable: true } }, { liquid: "0", emergencyFund: "0", investments: "0", restricted: "0", debt: "0", creditCardDebt: "0" }, [], "2026-12-06");
    expect(plan.emergencyFund.months).toBe(6);
  });
});
