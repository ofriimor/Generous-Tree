import "server-only";
import { z } from "zod";
import { DEFAULT_CATEGORIES } from "@/lib/domain/defaults";
import { generatePlan } from "@/lib/domain/plan";
import { addMonths, localDate } from "@/lib/domain/periods";
import type { Account, AccountType, Category, FinancialProfile, Goal, GoalHorizon } from "@/lib/domain/types";
import { D, parseAmount, toMoneyString } from "@/lib/money";
import type { AppContext } from "../session";
import { recordTransaction } from "./transactions";

const money = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => {
    if (v === null || v === undefined || v === "") return null;
    const d = parseAmount(v);
    return d && d.gte(0) ? toMoneyString(d) : null;
  });

export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1, "איך לקרוא לך?").max(40),
  age: z.coerce.number().int().min(16).max(110).nullable().optional(),
  employment: z.enum(["employee", "self_employed", "both", "student", "soldier", "unemployed", "retired", "other"]).nullable().optional(),
  preferredCurrency: z.string().regex(/^[A-Z]{3}$/).default("ILS"),
  grammaticalGender: z.enum(["f", "m", "neutral"]).default("neutral"),
  situation: z.string().max(40).nullable().optional(),
  improvementAreas: z.array(z.string().max(40)).max(10).default([]),
  income: z.object({
    salary: money,
    additional: money,
    freelance: money,
    support: money,
    irregular: money,
    isVariable: z.boolean().default(false),
    expectedChange: z.enum(["up", "down", "same"]).nullable().optional(),
  }),
  expenses: z.record(z.string(), money),
  categories: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        icon: z.string().max(40),
        color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        kind: z.enum(["expense", "income"]),
        isEssential: z.boolean().default(false),
        budget: money,
        expenseField: z.string().optional(),
        subcategories: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
      }),
    )
    .min(1, "צריך לפחות קטגוריה אחת")
    .max(60),
  assets: z.object({
    checking: money,
    savings: money,
    emergencyFund: money,
    investments: money,
    cash: money,
    pension: money,
    educationFund: money,
    loans: money,
    creditCard: money,
    otherAssets: money,
    otherLiabilities: money,
  }),
  goals: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        icon: z.string().max(40).default("target"),
        targetAmount: money,
        horizon: z.enum(["6m", "1y", "3y", "5y", "10y", "custom"]),
        targetDate: z.string().optional().nullable(),
        priority: z.enum(["high", "medium", "low"]).default("medium"),
      }),
    )
    .max(12)
    .default([]),
  personality: z.object({
    riskTolerance: z.coerce.number().int().min(1).max(5).nullable().optional(),
    knowledge: z.coerce.number().int().min(1).max(5).nullable().optional(),
    spendingStyle: z.enum(["saver", "balanced", "spender"]).nullable().optional(),
    stress: z.coerce.number().int().min(1).max(5).nullable().optional(),
    savingDiscipline: z.coerce.number().int().min(1).max(5).nullable().optional(),
    investmentExperience: z.enum(["none", "some", "experienced"]).nullable().optional(),
    enjoyVsSave: z.coerce.number().int().min(0).max(100).nullable().optional(),
  }),
});
export type OnboardingInput = z.input<typeof onboardingSchema>;

const HORIZON_MONTHS: Record<Exclude<GoalHorizon, "custom">, number> = { "6m": 6, "1y": 12, "3y": 36, "5y": 60, "10y": 120 };

export async function completeOnboarding(ctx: AppContext, raw: OnboardingInput, opts: { at?: string } = {}) {
  const parsed = onboardingSchema.safeParse(raw);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "נתונים לא תקינים");
  const data = parsed.data;
  const at = opts.at ?? new Date().toISOString();
  const today = localDate(at);
  const uid = ctx.userId;

  // Re-running onboarding must not duplicate setup.
  const existingAccounts = await ctx.store.listAccounts();
  const existingCategories = await ctx.store.listCategories();

  const profile: FinancialProfile = {
    userId: uid,
    displayName: data.displayName,
    age: data.age ?? null,
    employment: data.employment ?? null,
    preferredCurrency: data.preferredCurrency,
    grammaticalGender: data.grammaticalGender,
    situation: data.situation ?? null,
    improvementAreas: data.improvementAreas,
    income: {
      salary: data.income.salary,
      additional: data.income.additional,
      freelance: data.income.freelance,
      support: data.income.support,
      irregular: data.income.irregular,
      isVariable: data.income.isVariable,
      expectedChange: data.income.expectedChange ?? null,
    },
    expenses: data.expenses,
    personality: {
      riskTolerance: data.personality.riskTolerance ?? null,
      knowledge: data.personality.knowledge ?? null,
      spendingStyle: data.personality.spendingStyle ?? null,
      stress: data.personality.stress ?? null,
      savingDiscipline: data.personality.savingDiscipline ?? null,
      investmentExperience: data.personality.investmentExperience ?? null,
      enjoyVsSave: data.personality.enjoyVsSave ?? null,
    },
    onboardingCompletedAt: null,
    privacyMode: false,
    aiEnabled: true,
    insightPreferences: {},
  };
  await ctx.store.saveProfile(profile);

  // Categories (+ subcategories) and budgets.
  if (!existingCategories.length) {
    let order = 0;
    for (const c of data.categories) {
      const cat: Category = { id: crypto.randomUUID(), userId: uid, name: c.name, icon: c.icon, color: c.color, kind: c.kind, isEssential: c.isEssential, parentId: null, sortOrder: order++, isArchived: false };
      await ctx.store.saveCategory(cat);
      for (const sub of c.subcategories) {
        await ctx.store.saveCategory({ ...cat, id: crypto.randomUUID(), name: sub, parentId: cat.id, sortOrder: order++ });
      }
      const budget = c.budget ?? (c.expenseField ? data.expenses[c.expenseField] ?? null : null);
      if (c.kind === "expense" && budget && D(budget).gt(0)) {
        await ctx.store.saveBudget({ id: crypto.randomUUID(), userId: uid, categoryId: cat.id, amount: budget, month: null });
      }
    }
    // Ensure salary/other income categories exist even if the user removed them.
    const cats = await ctx.store.listCategories();
    if (!cats.some((c) => c.kind === "income")) {
      for (const t of DEFAULT_CATEGORIES.filter((x) => x.kind === "income")) {
        await ctx.store.saveCategory({ id: crypto.randomUUID(), userId: uid, name: t.name, icon: t.icon, color: t.color, kind: "income", isEssential: false, parentId: null, sortOrder: order++, isArchived: false });
      }
    }
  }

  // Accounts with opening balances (posted as opening equity, never as income).
  const a = data.assets;
  const plan: { key: keyof typeof a; type: AccountType; name: string; liability?: boolean }[] = [
    { key: "checking", type: "checking", name: "חשבון עו״ש" },
    { key: "savings", type: "savings", name: "חיסכון" },
    { key: "emergencyFund", type: "savings", name: "קרן חירום" },
    { key: "cash", type: "cash", name: "מזומן" },
    { key: "investments", type: "other_asset", name: "השקעות קיימות (סכום כולל)" },
    { key: "pension", type: "pension", name: "פנסיה" },
    { key: "educationFund", type: "education_fund", name: "קרן השתלמות" },
    { key: "otherAssets", type: "other_asset", name: "נכסים אחרים" },
    { key: "creditCard", type: "credit_card", name: "כרטיס אשראי", liability: true },
    { key: "loans", type: "loan", name: "הלוואות", liability: true },
    { key: "otherLiabilities", type: "other_liability", name: "התחייבויות אחרות", liability: true },
  ];
  const created: Record<string, Account> = {};
  if (!existingAccounts.length) {
    for (const p of plan) {
      const value = a[p.key];
      const always = p.key === "checking" || p.key === "creditCard";
      if (!always && (!value || D(value).isZero())) continue;
      const acc: Account = { id: crypto.randomUUID(), userId: uid, name: p.name, type: p.type, currency: "ILS", isArchived: false, createdAt: at, linkedAccountId: null, settlementDay: p.type === "credit_card" ? 10 : null };
      if (p.type === "credit_card" && created.checking) acc.linkedAccountId = created.checking.id;
      await ctx.store.saveAccount(acc);
      created[p.key] = acc;
      if (value && !D(value).isZero()) {
        await recordTransaction(
          ctx,
          { kind: "balance_adjustment", amount: p.liability ? D(value).neg().toString() : value, currency: "ILS", occurredAt: at, accountId: acc.id, notes: "יתרת פתיחה" },
          { source: "onboarding" },
        );
      }
    }
  }

  // Goals.
  const goals: Goal[] = [];
  const existingGoals = await ctx.store.listGoals();
  if (!existingGoals.length) {
    for (const g of data.goals) {
      if (!g.targetAmount) continue;
      const targetDate = g.horizon === "custom" && g.targetDate ? g.targetDate : addMonths(today, HORIZON_MONTHS[g.horizon as Exclude<GoalHorizon, "custom">] ?? 12);
      const isEmergency = /חירום/.test(g.name);
      const goal: Goal = {
        id: crypto.randomUUID(),
        userId: uid,
        name: g.name,
        icon: g.icon,
        targetAmount: g.targetAmount,
        targetDate,
        horizon: g.horizon,
        priority: g.priority,
        monthlyContribution: "0",
        allocatedAmount: isEmergency && a.emergencyFund ? a.emergencyFund : "0",
        linkedAccountIds: isEmergency && created.emergencyFund ? [created.emergencyFund.id] : [],
        inflationAdjusted: false,
        status: "active",
        createdAt: at,
      };
      goals.push(goal);
    }
  } else goals.push(...existingGoals);

  // Plan: deterministic, explained, and used to seed monthly contributions.
  const result = generatePlan(
    profile,
    {
      liquid: toMoneyString(D(a.checking).plus(D(a.savings)).plus(D(a.emergencyFund)).plus(D(a.cash))),
      emergencyFund: a.emergencyFund ?? "0",
      investments: toMoneyString(D(a.investments).plus(D(a.otherAssets))),
      restricted: toMoneyString(D(a.pension).plus(D(a.educationFund))),
      debt: toMoneyString(D(a.loans).plus(D(a.creditCard)).plus(D(a.otherLiabilities))),
      creditCardDebt: a.creditCard ?? "0",
    },
    goals,
    today,
  );
  for (const g of goals) {
    const alloc = result.allocations.find((x) => x.goalId === g.id);
    if (alloc) g.monthlyContribution = alloc.amount;
    await ctx.store.saveGoal(g);
  }
  await ctx.store.savePlan({ userId: uid, generatedAt: at, data: result });
  await ctx.store.saveProfile({ ...profile, onboardingCompletedAt: at });
  await ctx.store.appendAudit({ action: "onboarding.complete", entity: "profile", entityId: uid, meta: {} });
  return result;
}

/** Re-generate the plan from the current profile and goals (user can edit any time). */
export async function regeneratePlan(ctx: AppContext, balances: Parameters<typeof generatePlan>[1]) {
  const [profile, goals] = await Promise.all([ctx.store.getProfile(), ctx.store.listGoals()]);
  if (!profile) throw new Error("profile missing");
  const result = generatePlan(profile, balances, goals, localDate(new Date()));
  await ctx.store.savePlan({ userId: ctx.userId, generatedAt: new Date().toISOString(), data: result });
  return result;
}
