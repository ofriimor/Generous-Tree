import "server-only";
import { D, toMoneyString } from "@/lib/money";
import type { Account, Category, Goal, Insight, Transaction } from "@/lib/domain/types";
import type { CategoryView, InsightView, TxView } from "@/lib/view-types";

const DIRECTION: Record<string, 1 | -1 | 0> = {
  expense: -1,
  income: 1,
  refund: 1,
  transfer: 0,
  balance_adjustment: 0,
  investment_buy: 0,
  investment_sell: 0,
  dividend: 1,
  investment_fee: -1,
  investment_opening: 0,
  stock_split: 0,
};

export function txView(tx: Transaction, accounts: Map<string, Account>, categories: Map<string, Category>): TxView {
  const c = tx.categoryId ? categories.get(tx.categoryId) : undefined;
  return {
    id: tx.id,
    kind: tx.kind,
    status: tx.status,
    occurredAt: tx.occurredAt,
    merchant: tx.merchant,
    amount: tx.amount,
    currency: tx.currency,
    amountBase: toMoneyString(D(tx.amount).times(tx.fxRate)),
    direction: DIRECTION[tx.kind] ?? 0,
    categoryId: tx.categoryId,
    subcategoryId: tx.subcategoryId,
    categoryName: c?.name ?? null,
    categoryIcon: c?.icon ?? null,
    categoryColor: c?.color ?? null,
    paymentMethod: tx.paymentMethod,
    accountId: tx.accountId,
    accountName: tx.accountId ? accounts.get(tx.accountId)?.name ?? null : null,
    counterAccountName: tx.counterAccountId ? accounts.get(tx.counterAccountId)?.name ?? null : null,
    source: tx.source,
    confidence: tx.categorizationConfidence,
    method: tx.categorizationMethod,
    notes: tx.notes,
    symbol: tx.investment?.symbol ?? null,
  };
}

export function txViews(txs: Transaction[], accounts: Account[], categories: Category[]): TxView[] {
  const a = new Map(accounts.map((x) => [x.id, x]));
  const c = new Map(categories.map((x) => [x.id, x]));
  return txs.map((t) => txView(t, a, c));
}

export function insightView(i: Insight, goals: Goal[]): InsightView {
  return {
    id: i.id,
    type: i.type,
    severity: i.severity,
    title: i.title,
    detected: i.detected,
    whyItMatters: i.whyItMatters,
    action: i.action,
    estimatedMonthlyImpact: i.estimatedMonthlyImpact,
    goalName: i.goalId ? goals.find((g) => g.id === i.goalId)?.name ?? null : null,
    status: i.status,
  };
}

export function categoryViews(categories: Category[]): CategoryView[] {
  return categories.filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.name, icon: c.icon, color: c.color, kind: c.kind, parentId: c.parentId, isEssential: c.isEssential }));
}

export function greeting(date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Jerusalem" }).format(date));
  if (h >= 5 && h < 12) return "בוקר טוב";
  if (h >= 12 && h < 17) return "צהריים טובים";
  if (h >= 17 && h < 22) return "ערב טוב";
  return "לילה טוב";
}
