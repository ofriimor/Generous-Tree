import { D, Decimal, sum, toMoneyString, ZERO } from "@/lib/money";
import type { Account, AccountClass, AccountType, Bucket, LedgerEntry, Nominal, Transaction, TxKind } from "./types";

/**
 * The ledger is the single source of truth for balances. Every posted
 * transaction expands deterministically into balanced entries
 * (sum of amountBase == 0). Balances, net worth and cash-flow reports are
 * all derived from these entries — nothing updates a balance directly.
 */

export const LIABILITY_TYPES: AccountType[] = ["credit_card", "loan", "other_liability"];

export function isLiability(type: AccountType): boolean {
  return LIABILITY_TYPES.includes(type);
}

export function accountClass(type: AccountType): AccountClass {
  switch (type) {
    case "checking":
    case "savings":
    case "cash":
      return "liquid";
    case "brokerage":
    case "other_asset":
      return "invested";
    case "pension":
    case "education_fund":
      return "restricted";
    case "credit_card":
    case "loan":
    case "other_liability":
      return "debt";
  }
}

export const INVESTMENT_KINDS: TxKind[] = [
  "investment_buy",
  "investment_sell",
  "dividend",
  "investment_fee",
  "investment_opening",
  "stock_split",
];

export type PostingLine = Omit<LedgerEntry, "id" | "transactionId" | "userId" | "occurredAt">;

export interface PostingContext {
  accounts: Map<string, Account>;
  /** Required for investment_sell: cost basis of the units sold (from the portfolio engine). */
  saleCostBasis?: { native: Decimal; base: Decimal };
}

export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerError";
  }
}

function line(
  side: { accountId: string } | { nominal: Nominal },
  amount: Decimal,
  currency: string,
  amountBase: Decimal,
  opts: { bucket?: Bucket; categoryId?: string | null } = {},
): PostingLine {
  return {
    accountId: "accountId" in side ? side.accountId : null,
    nominal: "nominal" in side ? side.nominal : null,
    bucket: opts.bucket ?? "cash",
    amount: toMoneyString(amount),
    currency,
    amountBase: toMoneyString(amountBase),
    categoryId: opts.categoryId ?? null,
  };
}

function requireAccount(ctx: PostingContext, id: string | null, label: string): Account {
  if (!id) throw new LedgerError(`חסר חשבון: ${label}`);
  const acc = ctx.accounts.get(id);
  if (!acc) throw new LedgerError(`חשבון לא נמצא: ${label}`);
  return acc;
}

/** Expand a transaction into balanced ledger lines. Drafts produce no lines. */
export function buildPostings(tx: Transaction, ctx: PostingContext): PostingLine[] {
  if (tx.status === "draft") return [];
  const amount = D(tx.amount);
  const fx = D(tx.fxRate);
  if (fx.lte(0)) throw new LedgerError("שער המרה חייב להיות חיובי");
  const cur = tx.currency;
  const base = amount.times(fx).toDecimalPlaces(2);

  if (tx.kind !== "balance_adjustment" && tx.kind !== "stock_split" && amount.lt(0)) {
    throw new LedgerError("סכום חייב להיות חיובי");
  }

  const cat = tx.categoryId;
  let lines: PostingLine[];

  switch (tx.kind) {
    case "expense": {
      const acc = requireAccount(ctx, tx.accountId, "אמצעי תשלום");
      lines = [
        line({ nominal: "expense" }, amount, cur, base, { categoryId: cat }),
        line({ accountId: acc.id }, amount.neg(), cur, base.neg()),
      ];
      break;
    }
    case "income": {
      const acc = requireAccount(ctx, tx.accountId, "חשבון מקבל");
      lines = [
        line({ accountId: acc.id }, amount, cur, base),
        line({ nominal: "income" }, amount.neg(), cur, base.neg(), { categoryId: cat }),
      ];
      break;
    }
    case "refund": {
      const acc = requireAccount(ctx, tx.accountId, "חשבון מקבל");
      lines = [
        line({ accountId: acc.id }, amount, cur, base),
        line({ nominal: "expense" }, amount.neg(), cur, base.neg(), { categoryId: cat }),
      ];
      break;
    }
    case "transfer": {
      const from = requireAccount(ctx, tx.accountId, "חשבון מקור");
      const to = requireAccount(ctx, tx.counterAccountId, "חשבון יעד");
      if (from.id === to.id) throw new LedgerError("לא ניתן להעביר לאותו חשבון");
      const toAmount = tx.counterAmount ? D(tx.counterAmount) : amount;
      const toCur = tx.counterCurrency ?? cur;
      lines = [
        line({ accountId: to.id }, toAmount, toCur, base),
        line({ accountId: from.id }, amount.neg(), cur, base.neg()),
      ];
      break;
    }
    case "balance_adjustment": {
      // amount is the signed delta (new balance - ledger balance).
      const acc = requireAccount(ctx, tx.accountId, "חשבון");
      const nominal: Nominal = tx.source === "onboarding" ? "opening_equity" : "balance_adjustment";
      const signedBase = amount.times(fx).toDecimalPlaces(2);
      lines = [
        line({ accountId: acc.id }, amount, cur, signedBase),
        line({ nominal }, amount.neg(), cur, signedBase.neg()),
      ];
      break;
    }
    case "investment_buy": {
      const broker = requireAccount(ctx, tx.counterAccountId, "חשבון השקעות");
      const funding = requireAccount(ctx, tx.accountId ?? broker.id, "חשבון מממן");
      lines = [
        line({ accountId: broker.id }, amount, cur, base, { bucket: "holdings" }),
        line({ accountId: funding.id }, amount.neg(), cur, base.neg(), { bucket: "cash" }),
      ];
      break;
    }
    case "investment_sell": {
      const broker = requireAccount(ctx, tx.counterAccountId, "חשבון השקעות");
      const dest = requireAccount(ctx, tx.accountId ?? broker.id, "חשבון מקבל");
      if (!ctx.saleCostBasis) throw new LedgerError("חסר בסיס עלות למכירה");
      const costBase = ctx.saleCostBasis.base.toDecimalPlaces(2);
      const costNative = ctx.saleCostBasis.native;
      const gainBase = base.minus(costBase);
      const gainNative = amount.minus(costNative);
      lines = [
        line({ accountId: dest.id }, amount, cur, base, { bucket: "cash" }),
        line({ accountId: broker.id }, costNative.neg(), cur, costBase.neg(), { bucket: "holdings" }),
        line({ nominal: "realized_gain" }, gainNative.neg(), cur, gainBase.neg()),
      ];
      break;
    }
    case "dividend": {
      const broker = requireAccount(ctx, tx.counterAccountId ?? tx.accountId, "חשבון השקעות");
      const dest = requireAccount(ctx, tx.accountId ?? broker.id, "חשבון מקבל");
      lines = [
        line({ accountId: dest.id }, amount, cur, base, { bucket: "cash" }),
        line({ nominal: "dividend_income" }, amount.neg(), cur, base.neg()),
      ];
      break;
    }
    case "investment_fee": {
      const acc = requireAccount(ctx, tx.accountId ?? tx.counterAccountId, "חשבון");
      lines = [
        line({ nominal: "investment_fee" }, amount, cur, base),
        line({ accountId: acc.id }, amount.neg(), cur, base.neg(), { bucket: "cash" }),
      ];
      break;
    }
    case "investment_opening": {
      const broker = requireAccount(ctx, tx.counterAccountId, "חשבון השקעות");
      lines = [
        line({ accountId: broker.id }, amount, cur, base, { bucket: "holdings" }),
        line({ nominal: "opening_equity" }, amount.neg(), cur, base.neg()),
      ];
      break;
    }
    case "stock_split":
      lines = [];
      break;
  }

  assertBalanced(lines);
  return lines;
}

export function assertBalanced(lines: Pick<PostingLine, "amountBase">[]): void {
  const total = sum(lines.map((l) => l.amountBase));
  if (!total.isZero()) throw new LedgerError(`רישום לא מאוזן (${total.toString()})`);
}

export interface AccountBalance {
  accountId: string;
  /** Cash balance in account currency (debit-positive; liabilities are negative). */
  cash: Decimal;
  cashBase: Decimal;
  /** Cost basis of holdings in BASE currency (brokerage only). */
  holdingsCostBase: Decimal;
}

export function computeBalances(
  accounts: Account[],
  entries: Pick<LedgerEntry, "accountId" | "bucket" | "amount" | "amountBase" | "currency" | "occurredAt">[],
  asOf?: string,
): Map<string, AccountBalance> {
  const map = new Map<string, AccountBalance>();
  const byId = new Map(accounts.map((a) => [a.id, a]));
  for (const a of accounts) {
    map.set(a.id, { accountId: a.id, cash: ZERO, cashBase: ZERO, holdingsCostBase: ZERO });
  }
  for (const e of entries) {
    if (!e.accountId) continue;
    if (asOf && e.occurredAt > asOf) continue;
    const b = map.get(e.accountId);
    const acc = byId.get(e.accountId);
    if (!b || !acc) continue;
    if (e.bucket === "holdings") {
      b.holdingsCostBase = b.holdingsCostBase.plus(e.amountBase);
    } else {
      b.cashBase = b.cashBase.plus(e.amountBase);
      // Native balance: entries in the account's own currency add directly;
      // foreign-currency entries are carried at their historical base value.
      b.cash = b.cash.plus(e.currency === acc.currency ? D(e.amount) : D(e.amountBase));
    }
  }
  return map;
}

/** Amount the user owes on a liability account, as a positive number. */
export function owed(balance: AccountBalance): Decimal {
  return balance.cash.neg();
}

/**
 * Delta needed so the ledger matches a balance the user typed in.
 * For liabilities, `newBalance` is the positive amount owed.
 */
export function reconciliationDelta(account: Account, current: AccountBalance, newBalance: Decimal): Decimal {
  const target = isLiability(account.type) ? newBalance.neg() : newBalance;
  return target.minus(current.cash);
}
