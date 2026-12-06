import { D, Decimal, sum, ZERO } from "@/lib/money";
import { accountClass, computeBalances, isLiability, type AccountBalance } from "./ledger";
import { normalizeMerchant } from "./merchant";
import {
  addDays,
  bucketKey,
  bucketKeys,
  daysBetween,
  daysInMonth,
  endOfMonth,
  inRange,
  localDate,
  parseDay,
  startOfMonth,
  type DateRange,
  type Granularity,
} from "./periods";
import type { PortfolioSummary } from "./portfolio";
import type { Account, Budget, Category, LedgerEntry, Transaction } from "./types";

export interface FinanceData {
  accounts: Account[];
  transactions: Transaction[];
  entries: LedgerEntry[];
  categories: Category[];
  budgets: Budget[];
}

const posted = (t: Transaction) => t.status === "posted";

function entriesIn(entries: LedgerEntry[], range: DateRange) {
  return entries.filter((e) => inRange(localDate(e.occurredAt), range));
}

export interface CashflowSummary {
  income: Decimal;
  expenses: Decimal;
  net: Decimal;
  savingsRate: Decimal | null;
  avgDailySpending: Decimal;
  investmentContributions: Decimal;
  transactionCount: number;
  largestCategory: { categoryId: string | null; amount: Decimal } | null;
  days: number;
}

/**
 * Income/expense come only from nominal ledger lines, so transfers,
 * card settlements and investment purchases can never show up as spending.
 */
export function cashflow(data: FinanceData, range: DateRange, opts: { today?: string } = {}): CashflowSummary {
  const es = entriesIn(data.entries, range);
  const income = sum(es.filter((e) => e.nominal === "income").map((e) => e.amountBase)).neg();
  const expenses = sum(es.filter((e) => e.nominal === "expense").map((e) => e.amountBase));
  const byCat = new Map<string | null, Decimal>();
  for (const e of es) {
    if (e.nominal !== "expense") continue;
    byCat.set(e.categoryId, (byCat.get(e.categoryId) ?? ZERO).plus(e.amountBase));
  }
  let largest: CashflowSummary["largestCategory"] = null;
  for (const [categoryId, amount] of byCat) if (!largest || amount.gt(largest.amount)) largest = { categoryId, amount };

  const brokerIds = new Set(data.accounts.filter((a) => a.type === "brokerage").map((a) => a.id));
  let contributions = ZERO;
  for (const t of data.transactions) {
    if (!posted(t) || !inRange(localDate(t.occurredAt), range)) continue;
    const base = D(t.amount).times(t.fxRate);
    if (t.kind === "transfer" && t.counterAccountId && brokerIds.has(t.counterAccountId) && t.accountId && !brokerIds.has(t.accountId)) {
      contributions = contributions.plus(base);
    } else if (t.kind === "transfer" && t.accountId && brokerIds.has(t.accountId) && t.counterAccountId && !brokerIds.has(t.counterAccountId)) {
      contributions = contributions.minus(base);
    } else if (t.kind === "investment_buy" && t.accountId && !brokerIds.has(t.accountId)) {
      contributions = contributions.plus(base);
    }
  }

  const effectiveEnd = opts.today && opts.today < range.end ? opts.today : range.end;
  const days = Math.max(1, daysBetween(range.start, effectiveEnd < range.start ? range.start : effectiveEnd) + 1);
  return {
    income,
    expenses,
    net: income.minus(expenses),
    savingsRate: income.gt(0) ? income.minus(expenses).div(income) : null,
    avgDailySpending: expenses.div(days),
    investmentContributions: contributions,
    transactionCount: data.transactions.filter((t) => posted(t) && inRange(localDate(t.occurredAt), range)).length,
    largestCategory: largest,
    days,
  };
}

export interface CategorySlice {
  categoryId: string | null;
  name: string;
  color: string;
  icon: string;
  amount: Decimal;
  share: Decimal;
  count: number;
  budget: Decimal | null;
  budgetUsed: Decimal | null;
  previous: Decimal;
  change: Decimal | null;
}

export function categoryBreakdown(data: FinanceData, range: DateRange, prev: DateRange | null, months = 1): CategorySlice[] {
  const cats = new Map(data.categories.map((c) => [c.id, c]));
  const cur = new Map<string | null, Decimal>();
  const prevMap = new Map<string | null, Decimal>();
  const counts = new Map<string | null, number>();
  for (const e of data.entries) {
    if (e.nominal !== "expense") continue;
    const day = localDate(e.occurredAt);
    if (inRange(day, range)) cur.set(e.categoryId, (cur.get(e.categoryId) ?? ZERO).plus(e.amountBase));
    else if (prev && inRange(day, prev)) prevMap.set(e.categoryId, (prevMap.get(e.categoryId) ?? ZERO).plus(e.amountBase));
  }
  for (const t of data.transactions) {
    if (!posted(t) || t.kind !== "expense" || !inRange(localDate(t.occurredAt), range)) continue;
    counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
  }
  const total = sum([...cur.values()].filter((v) => v.gt(0)));
  const budgets = new Map(data.budgets.map((b) => [b.categoryId, D(b.amount)]));
  return [...cur.entries()]
    .filter(([, v]) => v.gt(0))
    .map(([categoryId, amount]) => {
      const c = categoryId ? cats.get(categoryId) : undefined;
      const budget = categoryId && budgets.has(categoryId) ? budgets.get(categoryId)!.times(months) : null;
      const previous = prevMap.get(categoryId) ?? ZERO;
      return {
        categoryId,
        name: c?.name ?? "ללא קטגוריה",
        color: c?.color ?? "#B8B8AE",
        icon: c?.icon ?? "circle-help",
        amount,
        share: total.isZero() ? ZERO : amount.div(total),
        count: counts.get(categoryId) ?? 0,
        budget,
        budgetUsed: budget && budget.gt(0) ? amount.div(budget) : null,
        previous,
        change: previous.gt(0) ? amount.minus(previous).div(previous) : null,
      };
    })
    .sort((a, b) => b.amount.comparedTo(a.amount));
}

export interface SeriesBucket {
  key: string;
  income: Decimal;
  expenses: Decimal;
  byCategory: Map<string | null, Decimal>;
  net: Decimal;
}

export function cashflowSeries(data: FinanceData, range: DateRange, g: Granularity): SeriesBucket[] {
  const buckets = new Map<string, SeriesBucket>(
    bucketKeys(range, g).map((k) => [k, { key: k, income: ZERO, expenses: ZERO, byCategory: new Map(), net: ZERO }]),
  );
  for (const e of entriesIn(data.entries, range)) {
    const b = buckets.get(bucketKey(localDate(e.occurredAt), g));
    if (!b) continue;
    if (e.nominal === "income") b.income = b.income.minus(e.amountBase);
    if (e.nominal === "expense") {
      b.expenses = b.expenses.plus(e.amountBase);
      b.byCategory.set(e.categoryId, (b.byCategory.get(e.categoryId) ?? ZERO).plus(e.amountBase));
    }
  }
  for (const b of buckets.values()) b.net = b.income.minus(b.expenses);
  return [...buckets.values()];
}

export interface MerchantStat {
  key: string;
  name: string;
  total: Decimal;
  count: number;
  categoryId: string | null;
}

export function topMerchants(data: FinanceData, range: DateRange, limit = 5): MerchantStat[] {
  const m = new Map<string, MerchantStat>();
  for (const t of data.transactions) {
    if (!posted(t) || t.kind !== "expense" || !inRange(localDate(t.occurredAt), range)) continue;
    const key = normalizeMerchant(t.merchant) || "—";
    const s = m.get(key) ?? { key, name: t.merchant ?? "ללא שם", total: ZERO, count: 0, categoryId: t.categoryId };
    s.total = s.total.plus(D(t.amount).times(t.fxRate));
    s.count += 1;
    m.set(key, s);
  }
  return [...m.values()].sort((a, b) => b.total.comparedTo(a.total)).slice(0, limit);
}

export function spendingByWeekday(data: FinanceData, range: DateRange): Decimal[] {
  const out = Array.from({ length: 7 }, () => ZERO);
  for (const e of entriesIn(data.entries, range)) {
    if (e.nominal !== "expense") continue;
    const dow = parseDay(localDate(e.occurredAt)).getUTCDay();
    out[dow] = out[dow]!.plus(e.amountBase);
  }
  return out;
}

/** Share of spending in the first/second/last third of the month. */
export function spendingByMonthThird(data: FinanceData, range: DateRange): Decimal[] {
  const out = [ZERO, ZERO, ZERO];
  for (const e of entriesIn(data.entries, range)) {
    if (e.nominal !== "expense") continue;
    const dom = Number(localDate(e.occurredAt).slice(8, 10));
    const i = dom <= 10 ? 0 : dom <= 20 ? 1 : 2;
    out[i] = out[i]!.plus(e.amountBase);
  }
  return out;
}

export function essentialSplit(data: FinanceData, range: DateRange): { essential: Decimal; discretionary: Decimal; uncategorized: Decimal } {
  const cats = new Map(data.categories.map((c) => [c.id, c]));
  let essential = ZERO;
  let discretionary = ZERO;
  let uncategorized = ZERO;
  for (const e of entriesIn(data.entries, range)) {
    if (e.nominal !== "expense") continue;
    const c = e.categoryId ? cats.get(e.categoryId) : undefined;
    if (!c) uncategorized = uncategorized.plus(e.amountBase);
    else if (c.isEssential) essential = essential.plus(e.amountBase);
    else discretionary = discretionary.plus(e.amountBase);
  }
  return { essential, discretionary, uncategorized };
}

export interface RecurringPayment {
  key: string;
  merchant: string;
  categoryId: string | null;
  averageAmount: Decimal;
  lastAmount: Decimal;
  previousAmount: Decimal | null;
  priceChanged: boolean;
  occurrences: number;
  lastDate: string;
  nextExpected: string;
  isSubscription: boolean;
}

const SUBSCRIPTION_HINTS = ["netflix", "spotify", "apple", "icloud", "youtube", "disney", "chatgpt", "openai", "claude", "anthropic", "google", "amazon prime", "yes", "hot", "partner", "cellcom", "סלקום", "פרטנר", "הוט", "גוגל", "נטפליקס", "ספוטיפיי", "חדר כושר", "gym", "holmes place", "הולמס"];

/** Monthly-ish payments to the same merchant with similar amounts. */
export function detectRecurring(data: FinanceData, today: string, lookbackDays = 200): RecurringPayment[] {
  const since = addDays(today, -lookbackDays);
  const groups = new Map<string, Transaction[]>();
  for (const t of data.transactions) {
    if (!posted(t) || t.kind !== "expense") continue;
    const day = localDate(t.occurredAt);
    if (day < since || day > today) continue;
    const key = normalizeMerchant(t.merchant);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  const subsCats = new Set(data.categories.filter((c) => /מנוי/.test(c.name)).map((c) => c.id));
  const out: RecurringPayment[] = [];
  for (const [key, list] of groups) {
    if (list.length < 3) continue;
    list.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    const days = list.map((t) => localDate(t.occurredAt));
    const months = new Set(days.map((d) => d.slice(0, 7)));
    if (months.size < 3) continue;
    const gaps = days.slice(1).map((d, i) => daysBetween(days[i]!, d));
    const monthlyGaps = gaps.filter((g) => g >= 24 && g <= 38).length;
    if (monthlyGaps < Math.max(2, gaps.length * 0.6)) continue;
    const amounts = list.map((t) => D(t.amount).times(t.fxRate));
    const avg = sum(amounts).div(amounts.length);
    const similar = amounts.filter((a) => a.minus(avg).abs().lte(avg.times(0.2))).length;
    if (similar < amounts.length * 0.7) continue;
    const last = amounts[amounts.length - 1]!;
    const prevAmount = amounts.length > 1 ? amounts[amounts.length - 2]! : null;
    const lastTx = list[list.length - 1]!;
    out.push({
      key,
      merchant: lastTx.merchant ?? key,
      categoryId: lastTx.categoryId,
      averageAmount: avg,
      lastAmount: last,
      previousAmount: prevAmount,
      priceChanged: Boolean(prevAmount && prevAmount.gt(0) && last.minus(prevAmount).abs().div(prevAmount).gt(0.03)),
      occurrences: list.length,
      lastDate: days[days.length - 1]!,
      nextExpected: addDays(days[days.length - 1]!, 30),
      isSubscription: (lastTx.categoryId !== null && subsCats.has(lastTx.categoryId)) || SUBSCRIPTION_HINTS.some((h) => key.includes(h)),
    });
  }
  return out.sort((a, b) => b.averageAmount.comparedTo(a.averageAmount));
}

/** Expenses far above the user's normal for that category. */
export function detectUnusual(data: FinanceData, range: DateRange, today: string): Transaction[] {
  const history = new Map<string | null, Decimal[]>();
  const since = addDays(today, -180);
  for (const t of data.transactions) {
    if (!posted(t) || t.kind !== "expense") continue;
    const d = localDate(t.occurredAt);
    if (d < since) continue;
    const list = history.get(t.categoryId) ?? [];
    list.push(D(t.amount).times(t.fxRate));
    history.set(t.categoryId, list);
  }
  const medians = new Map<string | null, Decimal>();
  for (const [k, list] of history) {
    if (list.length < 5) continue;
    const sorted = [...list].sort((a, b) => a.comparedTo(b));
    medians.set(k, sorted[Math.floor(sorted.length / 2)]!);
  }
  const recurringKeys = new Set(detectRecurring(data, today).map((r) => r.key));
  return data.transactions.filter((t) => {
    if (!posted(t) || t.kind !== "expense" || !inRange(localDate(t.occurredAt), range)) return false;
    if (recurringKeys.has(normalizeMerchant(t.merchant))) return false;
    const med = medians.get(t.categoryId);
    const amt = D(t.amount).times(t.fxRate);
    return Boolean(med && amt.gt(med.times(3)) && amt.gt(200));
  });
}

/** Same merchant + amount within 2 days, from different sources or repeated ingest. */
export function detectPossibleDuplicates(data: FinanceData, range: DateRange): [Transaction, Transaction][] {
  const list = data.transactions
    .filter((t) => posted(t) && t.kind === "expense" && inRange(localDate(t.occurredAt), range))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const out: [Transaction, Transaction][] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!;
      const b = list[j]!;
      if (daysBetween(localDate(a.occurredAt), localDate(b.occurredAt)) > 2) break;
      if (D(a.amount).eq(b.amount) && normalizeMerchant(a.merchant) === normalizeMerchant(b.merchant) && normalizeMerchant(a.merchant)) {
        out.push([a, b]);
      }
    }
  }
  return out;
}

export interface BudgetStatus {
  budget: Budget;
  category: Category | null;
  amount: Decimal;
  spent: Decimal;
  remaining: Decimal;
  used: Decimal;
  projected: Decimal | null;
  previousSpent: Decimal;
  state: "ok" | "approaching" | "over";
}

export function budgetStatuses(data: FinanceData, monthDay: string, today: string): BudgetStatus[] {
  const range = { start: startOfMonth(monthDay), end: endOfMonth(monthDay) };
  const prevStart = startOfMonth(addDays(range.start, -1));
  const prev = { start: prevStart, end: endOfMonth(prevStart) };
  const spent = new Map<string | null, Decimal>();
  const prevSpent = new Map<string | null, Decimal>();
  for (const e of data.entries) {
    if (e.nominal !== "expense") continue;
    const d = localDate(e.occurredAt);
    if (inRange(d, range)) spent.set(e.categoryId, (spent.get(e.categoryId) ?? ZERO).plus(e.amountBase));
    else if (inRange(d, prev)) prevSpent.set(e.categoryId, (prevSpent.get(e.categoryId) ?? ZERO).plus(e.amountBase));
  }
  const isCurrent = inRange(today, range);
  const elapsed = isCurrent ? Number(today.slice(8, 10)) : daysInMonth(range.start);
  const total = daysInMonth(range.start);
  const cats = new Map(data.categories.map((c) => [c.id, c]));
  return data.budgets
    .filter((b) => !b.month || b.month.slice(0, 7) === range.start.slice(0, 7))
    .map((b) => {
      const amount = D(b.amount);
      const s = spent.get(b.categoryId) ?? ZERO;
      const used = amount.gt(0) ? s.div(amount) : ZERO;
      // Projections need ~10 days of data; fixed essential costs (rent) are paid in one go and are not "approaching".
      const cat = cats.get(b.categoryId);
      const projected = isCurrent && elapsed >= 10 && !cat?.isEssential ? s.div(elapsed).times(total) : null;
      const state: BudgetStatus["state"] = used.gt(1.001)
        ? "over"
        : !cat?.isEssential && (used.gte(0.85) || (projected && projected.gt(amount.times(1.1))))
          ? "approaching"
          : "ok";
      return {
        budget: b,
        category: cats.get(b.categoryId) ?? null,
        amount,
        spent: s,
        remaining: amount.minus(s),
        used,
        projected,
        previousSpent: prevSpent.get(b.categoryId) ?? ZERO,
        state,
      };
    })
    .sort((a, b) => b.used.comparedTo(a.used));
}

export interface NetWorth {
  total: Decimal;
  liquid: Decimal;
  checking: Decimal;
  savings: Decimal;
  invested: Decimal;
  restricted: Decimal;
  liabilities: Decimal;
  byAccount: { account: Account; balance: AccountBalance; valueBase: Decimal }[];
}

/**
 * Net worth = assets − liabilities. Brokerage accounts are valued at
 * market value (from the portfolio summary) plus their cash bucket.
 */
export function netWorth(
  accounts: Account[],
  balances: Map<string, AccountBalance>,
  portfolio: PortfolioSummary | null,
  fx: Map<string, Decimal>,
): NetWorth {
  let liquid = ZERO,
    checking = ZERO,
    savings = ZERO,
    invested = ZERO,
    restricted = ZERO,
    liabilities = ZERO;
  const holdingsByBroker = new Map<string, Decimal>();
  for (const h of portfolio?.holdings ?? []) {
    holdingsByBroker.set(h.brokerageAccountId, (holdingsByBroker.get(h.brokerageAccountId) ?? ZERO).plus(h.marketValueBase));
  }
  const byAccount: NetWorth["byAccount"] = [];
  for (const a of accounts) {
    const b = balances.get(a.id);
    if (!b) continue;
    const rate = a.currency === "ILS" ? D(1) : fx.get(a.currency) ?? null;
    const cashValue = rate ? b.cash.times(rate) : b.cashBase;
    let value = cashValue;
    if (a.type === "brokerage") {
      const holdingsValue = portfolio ? holdingsByBroker.get(a.id) ?? ZERO : b.holdingsCostBase;
      value = cashValue.plus(holdingsValue);
    }
    byAccount.push({ account: a, balance: b, valueBase: value });
    if (a.isArchived && value.isZero()) continue;
    const cls = accountClass(a.type);
    if (cls === "debt") liabilities = liabilities.plus(value.neg());
    else if (cls === "liquid") {
      liquid = liquid.plus(value);
      if (a.type === "checking") checking = checking.plus(value);
      else savings = savings.plus(value);
    } else if (cls === "invested") invested = invested.plus(value);
    else restricted = restricted.plus(value);
  }
  return {
    total: liquid.plus(invested).plus(restricted).minus(liabilities),
    liquid,
    checking,
    savings,
    invested,
    restricted,
    liabilities,
    byAccount,
  };
}

/** Ledger-only net worth at past dates (investments at cost when no price history). */
export function netWorthSeries(
  data: FinanceData,
  dates: string[],
  investedValueAt?: (date: string) => Decimal | null,
): { date: string; value: Decimal }[] {
  return dates.map((date) => {
    const balances = computeBalances(data.accounts, data.entries, `${date}T23:59:59.999+02:00`);
    let total = ZERO;
    for (const a of data.accounts) {
      const b = balances.get(a.id);
      if (!b) continue;
      total = total.plus(b.cashBase);
      if (a.type === "brokerage" && !investedValueAt) total = total.plus(b.holdingsCostBase);
    }
    if (investedValueAt) total = total.plus(investedValueAt(date) ?? ZERO);
    return { date, value: total };
  });
}

export interface MonthOverview {
  income: Decimal;
  expenses: Decimal;
  saved: Decimal;
  savingsRate: Decimal | null;
  budgetTotal: Decimal;
  budgetRemaining: Decimal | null;
  /** Projection — clearly labeled as such in the UI. */
  projectedEndBalance: Decimal | null;
  projectedRemainingSpending: Decimal;
  expectedRemainingIncome: Decimal;
}

export function monthOverview(data: FinanceData, today: string, expectedMonthlyIncome: Decimal | null): MonthOverview {
  const range = { start: startOfMonth(today), end: endOfMonth(today) };
  const cf = cashflow(data, range, { today });
  const budgetTotal = sum(data.budgets.filter((b) => !b.month || b.month.slice(0, 7) === today.slice(0, 7)).map((b) => b.amount));
  const budgetedCats = new Set(data.budgets.map((b) => b.categoryId));
  const spentBudgeted = sum(
    entriesIn(data.entries, range)
      .filter((e) => e.nominal === "expense" && e.categoryId && budgetedCats.has(e.categoryId))
      .map((e) => e.amountBase),
  );
  // Average daily spending over the previous 90 days drives the projection.
  const histRange = { start: addDays(range.start, -90), end: addDays(range.start, -1) };
  const hist = cashflow(data, histRange);
  const hasHistory = data.entries.some((e) => localDate(e.occurredAt) < range.start && e.nominal === "expense");
  const dailyRate = hasHistory ? hist.expenses.div(90) : cf.avgDailySpending;
  const remainingDays = daysBetween(today, range.end);
  const projectedRemainingSpending = dailyRate.times(remainingDays);
  const expectedRemainingIncome = expectedMonthlyIncome ? Decimal.max(ZERO, expectedMonthlyIncome.minus(cf.income)) : ZERO;
  const checking = data.accounts.filter((a) => a.type === "checking");
  let projectedEndBalance: Decimal | null = null;
  if (checking.length) {
    const balances = computeBalances(data.accounts, data.entries);
    const current = sum(checking.map((a) => balances.get(a.id)?.cashBase ?? ZERO));
    // Credit-card spending settles from checking later; treat it as leaving checking within the month.
    projectedEndBalance = current.plus(expectedRemainingIncome).minus(projectedRemainingSpending);
  }
  return {
    income: cf.income,
    expenses: cf.expenses,
    saved: cf.net,
    savingsRate: cf.savingsRate,
    budgetTotal,
    budgetRemaining: budgetTotal.gt(0) ? budgetTotal.minus(spentBudgeted) : null,
    projectedEndBalance,
    projectedRemainingSpending,
    expectedRemainingIncome,
  };
}

export function liabilitiesOwed(accounts: Account[], balances: Map<string, AccountBalance>): Decimal {
  return sum(accounts.filter((a) => isLiability(a.type)).map((a) => balances.get(a.id)?.cash.neg() ?? ZERO));
}
