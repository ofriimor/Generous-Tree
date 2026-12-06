"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { reconciliationDelta } from "@/lib/domain/ledger";
import { addMonths, localDate } from "@/lib/domain/periods";
import type { Account, Goal, GoalHorizon, Insight } from "@/lib/domain/types";
import { isDemo } from "@/lib/env";
import { D, parseAmount, toMoneyString } from "@/lib/money";
import { aiClassifier } from "@/lib/server/ai/classifier";
import { parseCsv, type CsvMapping } from "@/lib/csv";
import { seedDemo } from "@/lib/server/demo";
import { MemorySystemStore, MemoryUserStore } from "@/lib/server/store/memory";
import { DEMO_COOKIE, DEMO_KIND_COOKIE, getContext, requireContext } from "@/lib/server/session";
import { createIngestToken, revokeIngestToken } from "@/lib/server/services/ingest";
import { completeOnboarding, type OnboardingInput } from "@/lib/server/services/onboarding";
import { loadFinance } from "@/lib/server/services/overview";
import { deleteTransaction, recordTransaction, updateTransaction, UserFacingError, type TxInput } from "@/lib/server/services/transactions";
import { supabaseServer, supabaseService } from "@/lib/server/supabase";

export type ActionResult<T = void> = { ok: true; data?: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    if (e instanceof UserFacingError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "נתונים לא תקינים" };
    console.error("[action]", e instanceof Error ? e.message : e);
    return { ok: false, error: e instanceof Error && /[֐-׿]/.test(e.message) ? e.message : "משהו השתבש. אפשר לנסות שוב." };
  }
}

/* --------------------------------- Auth ---------------------------------- */

export async function startDemo() {
  if (!isDemo()) redirect("/login");
  const uid = crypto.randomUUID();
  const jar = await cookies();
  jar.set(DEMO_COOKIE, uid, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
  jar.set(DEMO_KIND_COOKIE, "seeded", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
  await seedDemo({ userId: uid, email: null, demo: true, store: new MemoryUserStore(uid), system: new MemorySystemStore() });
  redirect("/");
}

export async function startEmptyDemo() {
  if (!isDemo()) redirect("/login");
  const jar = await cookies();
  jar.set(DEMO_COOKIE, crypto.randomUUID(), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
  jar.set(DEMO_KIND_COOKIE, "empty", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
  redirect("/onboarding");
}

const credentials = z.object({ email: z.email("כתובת אימייל לא תקינה"), password: z.string().min(8, "סיסמה של 8 תווים לפחות") });

export async function signIn(_: unknown, form: FormData): Promise<ActionResult<void>> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  const db = await supabaseServer();
  const { error } = await db.auth.signInWithPassword(parsed.data);
  if (error) return { ok: false, error: "האימייל או הסיסמה לא נכונים" };
  redirect("/");
}

export async function signUp(_: unknown, form: FormData): Promise<ActionResult<void>> {
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  const db = await supabaseServer();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const origin = process.env.NEXT_PUBLIC_APP_URL || (host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : "");
  const { data, error } = await db.auth.signUp({ ...parsed.data, options: { emailRedirectTo: origin ? `${origin}/auth/callback` : undefined } });
  if (error) return { ok: false, error: "לא הצלחנו ליצור חשבון. ייתכן שהאימייל כבר רשום." };
  if (!data.session) return { ok: true, data: undefined };
  redirect("/onboarding");
}

export async function signOut() {
  if (isDemo()) {
    (await cookies()).delete(DEMO_COOKIE);
    (await cookies()).delete(DEMO_KIND_COOKIE);
  } else {
    const db = await supabaseServer();
    await db.auth.signOut();
  }
  redirect("/login");
}

/* ------------------------------ Onboarding ------------------------------- */

export async function submitOnboarding(input: OnboardingInput): Promise<ActionResult<void>> {
  const res = await run(async () => {
    const ctx = await requireContext();
    await completeOnboarding(ctx, input);
  });
  if (res.ok) redirect("/plan");
  return res;
}

/* ----------------------------- Transactions ------------------------------ */

export async function addTransaction(input: TxInput): Promise<ActionResult<{ id: string; categoryId: string | null; status: string }>> {
  return run(async () => {
    const ctx = await requireContext();
    const profile = await ctx.store.getProfile();
    const tx = await recordTransaction(ctx, input, { ai: profile?.aiEnabled ? aiClassifier() : null });
    return { id: tx.id, categoryId: tx.categoryId, status: tx.status };
  });
}

export async function editTransaction(id: string, patch: Parameters<typeof updateTransaction>[2]): Promise<ActionResult<void>> {
  return run(async () => {
    await updateTransaction(await requireContext(), id, patch);
  });
}

export async function removeTransaction(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    await deleteTransaction(await requireContext(), id);
  });
}

export async function reconcileAccount(accountId: string, newBalance: string): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireContext();
    const fin = await loadFinance(ctx);
    const acc = fin.accounts.find((a) => a.id === accountId);
    if (!acc) throw new UserFacingError("חשבון לא נמצא");
    const target = parseAmount(newBalance);
    if (!target) throw new UserFacingError("יתרה לא תקינה");
    const delta = reconciliationDelta(acc, fin.balances.get(acc.id)!, target);
    if (delta.isZero()) return;
    await recordTransaction(ctx, {
      kind: "balance_adjustment",
      amount: delta.toString(),
      currency: acc.currency,
      occurredAt: new Date().toISOString(),
      accountId: acc.id,
      notes: `עדכון יתרה ידני: ${toMoneyString(target)}`,
      fxRate: acc.currency === "ILS" ? "1" : undefined,
    });
  });
}

const csvMappingSchema = z.object({
  date: z.number().int().min(0),
  amount: z.number().int().min(0),
  merchant: z.number().int().min(0),
  dateFormat: z.enum(["dmy", "ymd", "mdy"]),
  negativeIsExpense: z.boolean(),
  hasHeader: z.boolean(),
});

export async function importCsv(text: string, accountId: string, mapping: CsvMapping, paymentMethod: string | null): Promise<ActionResult<{ created: number; skipped: number; failed: number }>> {
  return run(async () => {
    const ctx = await requireContext();
    const m = csvMappingSchema.parse(mapping);
    if (text.length > 2_000_000) throw new UserFacingError("הקובץ גדול מדי (עד 2MB)");
    const rows = parseCsv(text, m);
    if (rows.length > 3000) throw new UserFacingError("עד 3,000 שורות בכל ייבוא");
    let created = 0,
      skipped = 0,
      failed = 0;
    const profile = await ctx.store.getProfile();
    const ai = profile?.aiEnabled ? aiClassifier() : null;
    for (const r of rows) {
      const ext = createHash("sha256").update(`${accountId}|${r.date}|${r.amount}|${r.merchant}|${r.index}`).digest("hex").slice(0, 32);
      if (await ctx.store.findTransactionByExternalId("csv_import", ext)) {
        skipped++;
        continue;
      }
      try {
        await recordTransaction(
          ctx,
          {
            kind: r.isExpense ? "expense" : "income",
            amount: r.amount,
            occurredAt: `${r.date}T12:00:00+02:00`,
            merchant: r.merchant,
            accountId,
            paymentMethod: (paymentMethod as TxInput["paymentMethod"]) ?? null,
          },
          { source: "csv_import", externalId: ext, ai: created < 40 ? ai : null },
        );
        created++;
      } catch {
        failed++;
      }
    }
    await ctx.store.appendAudit({ action: "csv.import", entity: "account", entityId: accountId, meta: { created, skipped, failed } });
    return { created, skipped, failed };
  });
}

/* --------------------------- Accounts & budgets -------------------------- */

const accountSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "צריך שם לחשבון").max(80),
  type: z.enum(["checking", "savings", "cash", "credit_card", "brokerage", "pension", "education_fund", "loan", "other_asset", "other_liability"]),
  currency: z.string().regex(/^[A-Z]{3}$/).default("ILS"),
  openingBalance: z.string().optional(),
  isArchived: z.boolean().optional(),
  linkedAccountId: z.string().nullable().optional(),
});

export async function saveAccount(input: z.input<typeof accountSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireContext();
    const data = accountSchema.parse(input);
    const existing = data.id ? (await ctx.store.listAccounts()).find((a) => a.id === data.id) : undefined;
    if (data.id && !existing) throw new UserFacingError("חשבון לא נמצא");
    const acc: Account = {
      id: existing?.id ?? crypto.randomUUID(),
      userId: ctx.userId,
      name: data.name,
      type: existing?.type ?? data.type,
      currency: existing?.currency ?? data.currency,
      isArchived: data.isArchived ?? false,
      linkedAccountId: data.linkedAccountId ?? existing?.linkedAccountId ?? null,
      settlementDay: existing?.settlementDay ?? null,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    await ctx.store.saveAccount(acc);
    if (!existing && data.openingBalance) {
      const v = parseAmount(data.openingBalance);
      if (v && !v.isZero()) {
        const liability = ["credit_card", "loan", "other_liability"].includes(acc.type);
        await recordTransaction(
          ctx,
          { kind: "balance_adjustment", amount: liability ? v.abs().neg().toString() : v.toString(), currency: acc.currency, occurredAt: new Date().toISOString(), accountId: acc.id, notes: "יתרת פתיחה" },
          { source: "onboarding" },
        );
      }
    }
    return { id: acc.id };
  });
}

export async function saveBudget(categoryId: string, amount: string | null): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireContext();
    if (!(await ctx.store.listCategories()).some((c) => c.id === categoryId)) throw new UserFacingError("קטגוריה לא נמצאה");
    const existing = (await ctx.store.listBudgets()).find((b) => b.categoryId === categoryId && b.month === null);
    const v = amount ? parseAmount(amount) : null;
    if (!v || v.lte(0)) {
      if (existing) await ctx.store.deleteBudget(existing.id);
      return;
    }
    await ctx.store.saveBudget({ id: existing?.id ?? crypto.randomUUID(), userId: ctx.userId, categoryId, amount: toMoneyString(v), month: null });
  });
}

/* ------------------------------ Categories ------------------------------- */

const categorySchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "צריך שם לקטגוריה").max(40),
  icon: z.string().max(40),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  kind: z.enum(["expense", "income"]).default("expense"),
  isEssential: z.boolean().default(false),
  parentId: z.string().nullable().optional(),
});

export async function saveCategory(input: z.input<typeof categorySchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireContext();
    const data = categorySchema.parse(input);
    const cats = await ctx.store.listCategories();
    const existing = data.id ? cats.find((c) => c.id === data.id) : undefined;
    if (data.id && !existing) throw new UserFacingError("קטגוריה לא נמצאה");
    if (data.parentId && !cats.some((c) => c.id === data.parentId)) throw new UserFacingError("קטגוריית אב לא נמצאה");
    const id = existing?.id ?? crypto.randomUUID();
    await ctx.store.saveCategory({
      id,
      userId: ctx.userId,
      name: data.name,
      icon: data.icon,
      color: data.color,
      kind: existing?.kind ?? data.kind,
      isEssential: data.isEssential,
      parentId: data.parentId ?? null,
      sortOrder: existing?.sortOrder ?? cats.length,
      isArchived: false,
    });
    return { id };
  });
}

export async function removeCategory(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireContext();
    await ctx.store.deleteCategory(id);
  });
}

export async function regenerateMyPlan(balances: { liquid: string; emergencyFund: string; investments: string; restricted: string; debt: string; creditCardDebt: string }): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireContext();
    const { regeneratePlan } = await import("@/lib/server/services/onboarding");
    await regeneratePlan(ctx, balances);
  });
}

/* --------------------------------- Goals --------------------------------- */

const goalSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "צריך שם ליעד").max(60),
  icon: z.string().max(40).default("target"),
  targetAmount: z.string(),
  horizon: z.enum(["6m", "1y", "3y", "5y", "10y", "custom"]),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  priority: z.enum(["high", "medium", "low"]),
  monthlyContribution: z.string().optional(),
  allocatedAmount: z.string().optional(),
  linkedAccountIds: z.array(z.string()).default([]),
  inflationAdjusted: z.boolean().default(false),
  status: z.enum(["active", "achieved", "paused"]).default("active"),
});

const HORIZON_MONTHS: Record<Exclude<GoalHorizon, "custom">, number> = { "6m": 6, "1y": 12, "3y": 36, "5y": 60, "10y": 120 };

export async function saveGoal(input: z.input<typeof goalSchema>): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const ctx = await requireContext();
    const data = goalSchema.parse(input);
    const target = parseAmount(data.targetAmount);
    if (!target || target.lte(0)) throw new UserFacingError("סכום יעד לא תקין");
    const accounts = await ctx.store.listAccounts();
    for (const id of data.linkedAccountIds) if (!accounts.some((a) => a.id === id)) throw new UserFacingError("חשבון לא נמצא");
    const goals = await ctx.store.listGoals();
    const existing = data.id ? goals.find((g) => g.id === data.id) : undefined;
    if (data.id && !existing) throw new UserFacingError("יעד לא נמצא");
    const today = localDate(new Date());
    const targetDate = data.horizon === "custom" ? data.targetDate ?? addMonths(today, 12) : existing && existing.horizon === data.horizon ? existing.targetDate : addMonths(today, HORIZON_MONTHS[data.horizon]);
    if (targetDate <= today) throw new UserFacingError("תאריך היעד צריך להיות בעתיד");
    const goal: Goal = {
      id: existing?.id ?? crypto.randomUUID(),
      userId: ctx.userId,
      name: data.name,
      icon: data.icon,
      targetAmount: toMoneyString(target),
      targetDate,
      horizon: data.horizon,
      priority: data.priority,
      monthlyContribution: toMoneyString(parseAmount(data.monthlyContribution ?? "0") ?? D(0)),
      allocatedAmount: toMoneyString(parseAmount(data.allocatedAmount ?? "0") ?? D(0)),
      linkedAccountIds: data.linkedAccountIds,
      inflationAdjusted: data.inflationAdjusted,
      status: data.status,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    await ctx.store.saveGoal(goal);
    await ctx.store.appendAudit({ action: existing ? "goal.update" : "goal.create", entity: "goal", entityId: goal.id, meta: {} });
    return { id: goal.id };
  });
}

export async function removeGoal(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireContext();
    await ctx.store.deleteGoal(id);
  });
}

/* ------------------------- Insights & preferences ------------------------ */

export async function setInsightStatus(id: string, status: Insight["status"]): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireContext();
    if (!["new", "saved", "dismissed", "completed"].includes(status)) throw new UserFacingError("סטטוס לא תקין");
    await ctx.store.setInsightStatus(id, status);
  });
}

export async function setPrivacyMode(on: boolean): Promise<ActionResult<void>> {
  const ctx = await getContext();
  if (!ctx) return { ok: false, error: "לא מחובר" };
  const p = await ctx.store.getProfile();
  if (p) await ctx.store.saveProfile({ ...p, privacyMode: on });
  return { ok: true };
}

const prefsSchema = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  grammaticalGender: z.enum(["f", "m", "neutral"]).optional(),
  aiEnabled: z.boolean().optional(),
  insightPreferences: z.record(z.string(), z.boolean()).optional(),
  preferredCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
});

export async function updatePreferences(input: z.input<typeof prefsSchema>): Promise<ActionResult<void>> {
  return run(async () => {
    const ctx = await requireContext();
    const data = prefsSchema.parse(input);
    const p = await ctx.store.getProfile();
    if (!p) throw new UserFacingError("פרופיל לא נמצא");
    await ctx.store.saveProfile({ ...p, ...data, insightPreferences: { ...p.insightPreferences, ...(data.insightPreferences ?? {}) } });
  });
}

/* ---------------------------- Assistant changes -------------------------- */

const proposalSchema = z.object({ type: z.enum(["set_budget", "set_goal_contribution"]), categoryId: z.string().optional(), goalId: z.string().optional(), amount: z.string() });

/** Applies an assistant proposal — only ever called from an explicit user confirmation. */
export async function applyProposal(input: z.input<typeof proposalSchema>): Promise<ActionResult<void>> {
  const p = proposalSchema.parse(input);
  if (p.type === "set_budget" && p.categoryId) return saveBudget(p.categoryId, p.amount);
  return run(async () => {
    const ctx = await requireContext();
    const g = (await ctx.store.listGoals()).find((x) => x.id === p.goalId);
    if (!g) throw new UserFacingError("יעד לא נמצא");
    await ctx.store.saveGoal({ ...g, monthlyContribution: toMoneyString(parseAmount(p.amount) ?? D(0)) });
    await ctx.store.appendAudit({ action: "assistant.proposal_applied", entity: "goal", entityId: g.id, meta: { amount: p.amount } });
  });
}

/* ------------------------------ Integrations ----------------------------- */

export async function createToken(name: string, defaultAccountId: string | null): Promise<ActionResult<{ raw: string }>> {
  return run(async () => {
    const ctx = await requireContext();
    if (defaultAccountId && !(await ctx.store.listAccounts()).some((a) => a.id === defaultAccountId)) throw new UserFacingError("חשבון לא נמצא");
    const { raw } = await createIngestToken(ctx, name, defaultAccountId);
    return { raw };
  });
}

export async function revokeToken(id: string): Promise<ActionResult<void>> {
  return run(async () => {
    await revokeIngestToken(await requireContext(), id);
  });
}

/* ----------------------------- Account deletion -------------------------- */

export async function deleteMyAccount(confirmText: string): Promise<ActionResult<void>> {
  if (confirmText.trim() !== "מחיקה") return { ok: false, error: "כדי למחוק יש להקליד: מחיקה" };
  const ctx = await requireContext();
  await ctx.store.deleteAllData();
  if (!ctx.demo) {
    const db = await supabaseServer();
    await db.auth.signOut();
    // Cascades remove every remaining user-owned row.
    await supabaseService().auth.admin.deleteUser(ctx.userId);
  } else {
    (await cookies()).delete(DEMO_COOKIE);
  }
  redirect("/login?deleted=1");
}
