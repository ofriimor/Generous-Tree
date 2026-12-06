import "server-only";
import { z } from "zod";
import { categorize, learnedRuleFromCorrection, type AiClassifier } from "@/lib/domain/categorize";
import { INVESTMENT_KINDS, LedgerError } from "@/lib/domain/ledger";
import { normalizeMerchant } from "@/lib/domain/merchant";
import { computePortfolio } from "@/lib/domain/portfolio";
import { postingsFor, toEntries } from "@/lib/domain/post";
import { BASE_CURRENCY, type Security, type Transaction, type TxSource } from "@/lib/domain/types";
import { D, parseAmount, toMoneyString, toQtyString } from "@/lib/money";
import { fxRateFor } from "../fx";
import { getQuote, mapInstrumentType, searchSymbols } from "../market";
import type { AppContext } from "../session";

const amountString = z
  .union([z.string(), z.number()])
  .transform((v, c) => {
    const d = parseAmount(v);
    if (!d) {
      c.addIssue({ code: "custom", message: "סכום לא תקין" });
      return z.NEVER;
    }
    return d.toString();
  });

export const txInputSchema = z.object({
  kind: z.enum(["expense", "income", "transfer", "refund", "balance_adjustment", "investment_buy", "investment_sell", "dividend", "investment_fee", "investment_opening", "stock_split"]),
  amount: amountString.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).default("ILS"),
  fxRate: amountString.optional(),
  occurredAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "תאריך לא תקין"),
  merchant: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  categoryId: z.string().optional().nullable(),
  subcategoryId: z.string().optional().nullable(),
  paymentMethod: z.enum(["debit_card", "credit_card", "apple_pay", "bit", "cash", "bank_transfer", "standing_order", "other"]).optional().nullable(),
  accountId: z.string().optional().nullable(),
  counterAccountId: z.string().optional().nullable(),
  counterAmount: amountString.optional().nullable(),
  status: z.enum(["posted", "draft"]).default("posted"),
  investment: z
    .object({
      symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9.\-:]{1,20}$/, "סימול לא תקין"),
      name: z.string().max(120).optional(),
      quantity: amountString,
      price: amountString,
      fee: amountString.default("0"),
      splitFrom: amountString.optional(),
      splitTo: amountString.optional(),
    })
    .optional()
    .nullable(),
});
export type TxInput = z.input<typeof txInputSchema>;

export class UserFacingError extends Error {}

async function resolveSecurity(ctx: AppContext, symbol: string, name: string | undefined, currency: string): Promise<Security> {
  const existing = await ctx.system.getSecurityBySymbol(symbol);
  if (existing) return existing;
  // Well-known ETFs are typed even when no market-data provider is connected.
  const KNOWN_ETFS = ["VOO", "SPY", "IVV", "VTI", "QQQ", "QQQM", "VT", "VXUS", "SCHD", "VGT", "VUG", "VEA", "VWO", "BND", "AGG", "IWM", "DIA", "CSPX", "VWRA", "SXR8"];
  let sec: Security = { id: crypto.randomUUID(), symbol, name: name || symbol, type: KNOWN_ETFS.includes(symbol) ? "etf" : "stock", currency, exchange: null, sector: null, country: null };
  const found = (await searchSymbols(symbol)).find((s) => s.symbol === symbol);
  if (found) sec = { ...sec, name: found.name, type: found.type ? mapInstrumentType(found.type) : sec.type, currency: found.currency || currency, exchange: found.exchange, country: found.country || null };
  else {
    const q = await getQuote(symbol);
    if (q) sec = { ...sec, name: q.name || sec.name, currency: q.currency, exchange: q.exchange };
  }
  await ctx.system.saveSecurity(sec);
  return (await ctx.system.getSecurityBySymbol(symbol)) ?? sec;
}

/** Re-post every later sale of the same security (their cost basis depends on earlier lots). */
async function repostDependentSales(ctx: AppContext, securityId: string, after: string) {
  const [accounts, all] = await Promise.all([ctx.store.listAccounts(), ctx.store.listTransactions()]);
  const sales = all
    .filter((t) => t.kind === "investment_sell" && t.investment?.securityId === securityId && t.occurredAt >= after)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  for (const s of sales) {
    const lines = postingsFor(s, accounts, all);
    await ctx.store.saveTransaction(s, toEntries(s, lines, () => crypto.randomUUID()));
  }
}

function assertPortfolioValid(txs: Transaction[]) {
  try {
    computePortfolio(txs);
  } catch (e) {
    throw new UserFacingError(e instanceof Error ? e.message : "פעולת השקעה לא תקינה");
  }
}

export interface RecordOptions {
  source?: TxSource;
  externalId?: string | null;
  ai?: AiClassifier | null;
  id?: string;
}

export async function recordTransaction(ctx: AppContext, raw: TxInput, opts: RecordOptions = {}): Promise<Transaction> {
  const parsed = txInputSchema.safeParse(raw);
  if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "נתונים לא תקינים");
  const input = parsed.data;
  const [accounts, categories, rules, history] = await Promise.all([
    ctx.store.listAccounts(),
    ctx.store.listCategories(),
    ctx.store.listMerchantRules(),
    ctx.store.listTransactions(),
  ]);
  const accountIds = new Set(accounts.map((a) => a.id));
  for (const id of [input.accountId, input.counterAccountId]) {
    if (id && !accountIds.has(id)) throw new UserFacingError("חשבון לא נמצא");
  }
  for (const id of [input.categoryId, input.subcategoryId]) {
    if (id && !categories.some((c) => c.id === id)) throw new UserFacingError("קטגוריה לא נמצאה");
  }

  const occurredAt = new Date(input.occurredAt).toISOString();
  let currency = input.currency;
  let investment: Transaction["investment"] = null;
  let amount = input.amount ? D(input.amount) : null;

  if (INVESTMENT_KINDS.includes(input.kind) && input.kind !== "investment_fee") {
    if (!input.investment) throw new UserFacingError("חסרים פרטי נייר הערך");
    const inv = input.investment;
    const sec = await resolveSecurity(ctx, inv.symbol, inv.name, currency);
    currency = input.currency || sec.currency;
    const qty = D(inv.quantity);
    const price = D(inv.price);
    const fee = D(inv.fee);
    if (input.kind !== "stock_split" && input.kind !== "dividend" && qty.lte(0)) throw new UserFacingError("כמות חייבת להיות גדולה מאפס");
    if (input.kind === "investment_buy" || input.kind === "investment_opening") amount = qty.times(price).plus(fee);
    if (input.kind === "investment_sell") amount = qty.times(price).minus(fee);
    if (input.kind === "stock_split") amount = D(0);
    investment = {
      securityId: sec.id,
      symbol: sec.symbol,
      quantity: toQtyString(qty),
      price: price.toString(),
      fee: toMoneyString(fee),
      splitFrom: inv.splitFrom ?? null,
      splitTo: inv.splitTo ?? null,
    };
  }
  if (!amount) throw new UserFacingError("חסר סכום");
  if (input.kind !== "balance_adjustment" && amount.lt(0)) throw new UserFacingError("הסכום חייב להיות חיובי");

  let fxRate = input.fxRate ? D(input.fxRate) : null;
  if (currency === BASE_CURRENCY) fxRate = D(1);
  if (!fxRate) {
    const q = await fxRateFor(ctx.system, currency, occurredAt.slice(0, 10), !ctx.demo);
    if (!q) throw new UserFacingError(`לא נמצא שער ${currency} לתאריך הזה — אפשר להזין שער ידנית`);
    fxRate = q.rate;
  }

  let categoryId = input.categoryId ?? null;
  let subcategoryId = input.subcategoryId ?? null;
  let confidence: number | null = categoryId ? 1 : null;
  let method: Transaction["categorizationMethod"] = categoryId ? "manual" : null;
  let status = input.status;
  if (!categoryId && (input.kind === "expense" || input.kind === "income" || input.kind === "refund")) {
    const r = await categorize(
      { merchant: input.merchant ?? null, notes: input.notes ?? null, amount: amount.toString(), kind: input.kind },
      { categories, rules, history: history.slice(0, 2000), ai: opts.ai ?? null },
    );
    categoryId = r.categoryId;
    subcategoryId = r.subcategoryId;
    confidence = r.confidence;
    method = r.method;
    // Uncertain automated imports wait for the user's confirmation.
    if (r.requiresReview && opts.source === "apple_pay_shortcut") status = "draft";
  }

  const now = new Date().toISOString();
  const tx: Transaction = {
    id: opts.id ?? crypto.randomUUID(),
    userId: ctx.userId,
    kind: input.kind,
    status,
    occurredAt,
    amount: toMoneyString(amount),
    currency,
    fxRate: fxRate.toString(),
    merchant: input.merchant?.trim() || null,
    notes: input.notes?.trim() || null,
    categoryId,
    subcategoryId,
    paymentMethod: input.paymentMethod ?? null,
    accountId: input.accountId ?? null,
    counterAccountId: input.counterAccountId ?? null,
    counterAmount: input.counterAmount ? toMoneyString(input.counterAmount) : null,
    counterCurrency: input.counterAmount && input.counterAccountId ? accounts.find((a) => a.id === input.counterAccountId)?.currency ?? null : null,
    source: opts.source ?? "manual",
    externalId: opts.externalId ?? null,
    categorizationConfidence: confidence,
    categorizationMethod: method,
    investment,
    createdAt: now,
    updatedAt: now,
  };

  const all = [...history.filter((t) => t.id !== tx.id), tx];
  if (investment) assertPortfolioValid(all);
  let lines;
  try {
    lines = postingsFor(tx, accounts, all);
  } catch (e) {
    if (e instanceof LedgerError || e instanceof Error) throw new UserFacingError(e.message);
    throw e;
  }
  await ctx.store.saveTransaction(tx, toEntries(tx, lines, () => crypto.randomUUID()));
  if (investment) await repostDependentSales(ctx, investment.securityId, occurredAt);
  await ctx.store.appendAudit({ action: "transaction.create", entity: "transaction", entityId: tx.id, meta: { kind: tx.kind, source: tx.source } });
  return tx;
}

export const txPatchSchema = z.object({
  amount: amountString.optional(),
  occurredAt: z.string().optional(),
  merchant: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  categoryId: z.string().nullable().optional(),
  subcategoryId: z.string().nullable().optional(),
  paymentMethod: txInputSchema.shape.paymentMethod,
  accountId: z.string().nullable().optional(),
  counterAccountId: z.string().nullable().optional(),
  status: z.enum(["posted", "draft"]).optional(),
});

export async function updateTransaction(ctx: AppContext, id: string, raw: z.input<typeof txPatchSchema>): Promise<Transaction> {
  const parsed = txPatchSchema.safeParse(raw);
  if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "נתונים לא תקינים");
  const patch = parsed.data;
  const existing = await ctx.store.getTransaction(id);
  if (!existing) throw new UserFacingError("הפעולה לא נמצאה");
  const [accounts, categories, all] = await Promise.all([ctx.store.listAccounts(), ctx.store.listCategories(), ctx.store.listTransactions()]);
  for (const aid of [patch.accountId, patch.counterAccountId]) if (aid && !accounts.some((a) => a.id === aid)) throw new UserFacingError("חשבון לא נמצא");
  if (patch.categoryId && !categories.some((c) => c.id === patch.categoryId)) throw new UserFacingError("קטגוריה לא נמצאה");

  const next: Transaction = { ...existing, updatedAt: new Date().toISOString() };
  if (patch.amount !== undefined && !existing.investment) next.amount = toMoneyString(patch.amount);
  if (patch.occurredAt) next.occurredAt = new Date(patch.occurredAt).toISOString();
  if (patch.merchant !== undefined) next.merchant = patch.merchant || null;
  if (patch.notes !== undefined) next.notes = patch.notes || null;
  if (patch.paymentMethod !== undefined) next.paymentMethod = patch.paymentMethod ?? null;
  if (patch.accountId !== undefined) next.accountId = patch.accountId;
  if (patch.counterAccountId !== undefined) next.counterAccountId = patch.counterAccountId;
  if (patch.status) next.status = patch.status;
  const categoryChanged = patch.categoryId !== undefined && patch.categoryId !== existing.categoryId;
  if (patch.categoryId !== undefined) {
    next.categoryId = patch.categoryId;
    next.subcategoryId = patch.subcategoryId ?? null;
    next.categorizationMethod = "manual";
    next.categorizationConfidence = 1;
  }

  const merged = all.map((t) => (t.id === id ? next : t));
  if (next.investment) assertPortfolioValid(merged);
  let lines;
  try {
    lines = postingsFor(next, accounts, merged);
  } catch (e) {
    throw new UserFacingError(e instanceof Error ? e.message : "שגיאה");
  }
  await ctx.store.saveTransaction(next, toEntries(next, lines, () => crypto.randomUUID()));
  if (next.investment) await repostDependentSales(ctx, next.investment.securityId, existing.occurredAt < next.occurredAt ? existing.occurredAt : next.occurredAt);

  // Learn from corrections so the next transaction from this merchant is right.
  if (categoryChanged && next.categoryId && next.merchant) {
    const rule = learnedRuleFromCorrection(next.merchant, next.categoryId, next.subcategoryId);
    if (rule) {
      const rules = await ctx.store.listMerchantRules();
      const prev = rules.find((r) => r.origin === "learned" && r.pattern === rule.pattern);
      await ctx.store.saveMerchantRule({ ...rule, id: prev?.id ?? crypto.randomUUID(), userId: ctx.userId, hits: (prev?.hits ?? 0) + 1, updatedAt: new Date().toISOString() });
    }
  }
  await ctx.store.appendAudit({ action: "transaction.update", entity: "transaction", entityId: id, meta: { fields: Object.keys(patch) } });
  return next;
}

export async function deleteTransaction(ctx: AppContext, id: string): Promise<void> {
  const existing = await ctx.store.getTransaction(id);
  if (!existing) throw new UserFacingError("הפעולה לא נמצאה");
  if (existing.investment) {
    const remaining = (await ctx.store.listTransactions()).filter((t) => t.id !== id);
    assertPortfolioValid(remaining);
  }
  await ctx.store.deleteTransaction(id);
  if (existing.investment) await repostDependentSales(ctx, existing.investment.securityId, existing.occurredAt);
  await ctx.store.appendAudit({ action: "transaction.delete", entity: "transaction", entityId: id, meta: { kind: existing.kind } });
}

/** Apply a category to every uncategorized/auto-categorized transaction from the same merchant. */
export async function applyCategoryToMerchant(ctx: AppContext, merchant: string, categoryId: string) {
  const key = normalizeMerchant(merchant);
  const all = await ctx.store.listTransactions();
  let n = 0;
  for (const t of all) {
    if (normalizeMerchant(t.merchant) !== key || t.categoryId === categoryId || t.categorizationMethod === "manual") continue;
    await updateTransaction(ctx, t.id, { categoryId });
    n++;
  }
  return n;
}
