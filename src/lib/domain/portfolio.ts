import { D, Decimal, ZERO } from "@/lib/money";
import type { Security, Transaction } from "./types";
import { BASE_CURRENCY } from "./types";

/**
 * Positions are derived from investment transactions only (average-cost
 * method). Nothing stores a position directly, so the ledger and the
 * portfolio can never disagree.
 */

export interface Position {
  brokerageAccountId: string;
  securityId: string;
  symbol: string;
  currency: string;
  quantity: Decimal;
  /** Cost basis including commissions, in security currency. */
  costNative: Decimal;
  /** Cost basis in base currency at historical exchange rates. */
  costBase: Decimal;
  realizedBase: Decimal;
  dividendsBase: Decimal;
  feesBase: Decimal;
  firstBoughtAt: string | null;
}

export interface PortfolioLedger {
  positions: Map<string, Position>;
  realizedBase: Decimal;
  dividendsBase: Decimal;
  feesBase: Decimal;
  /** Cost of everything ever sold (for return-on-capital denominators). */
  soldCostBase: Decimal;
}

export const positionKey = (brokerageAccountId: string, securityId: string) => `${brokerageAccountId}:${securityId}`;

function sortTx(txs: Transaction[]) {
  return [...txs].sort((a, b) => (a.occurredAt === b.occurredAt ? a.createdAt.localeCompare(b.createdAt) : a.occurredAt.localeCompare(b.occurredAt)));
}

export function computePortfolio(txs: Transaction[], opts: { asOf?: string; excludeTxId?: string } = {}): PortfolioLedger {
  const positions = new Map<string, Position>();
  let realizedBase = ZERO;
  let dividendsBase = ZERO;
  let feesBase = ZERO;
  let soldCostBase = ZERO;

  for (const tx of sortTx(txs)) {
    if (tx.status !== "posted" || !tx.investment) {
      if (tx.kind === "investment_fee" && tx.status === "posted" && (!opts.asOf || tx.occurredAt <= opts.asOf)) {
        feesBase = feesBase.plus(D(tx.amount).times(tx.fxRate));
      }
      continue;
    }
    if (opts.asOf && tx.occurredAt > opts.asOf) continue;
    if (opts.excludeTxId && tx.id === opts.excludeTxId) continue;
    const inv = tx.investment;
    const broker = tx.counterAccountId ?? tx.accountId;
    if (!broker) continue;
    const key = positionKey(broker, inv.securityId);
    let p = positions.get(key);
    if (!p) {
      p = {
        brokerageAccountId: broker,
        securityId: inv.securityId,
        symbol: inv.symbol,
        currency: tx.currency,
        quantity: ZERO,
        costNative: ZERO,
        costBase: ZERO,
        realizedBase: ZERO,
        dividendsBase: ZERO,
        feesBase: ZERO,
        firstBoughtAt: null,
      };
      positions.set(key, p);
    }
    const qty = D(inv.quantity);
    const fee = D(inv.fee);
    const fx = D(tx.fxRate);
    switch (tx.kind) {
      case "investment_buy":
      case "investment_opening": {
        const costNative = D(tx.amount);
        p.quantity = p.quantity.plus(qty);
        p.costNative = p.costNative.plus(costNative);
        p.costBase = p.costBase.plus(costNative.times(fx).toDecimalPlaces(2));
        p.feesBase = p.feesBase.plus(fee.times(fx));
        feesBase = feesBase.plus(fee.times(fx));
        p.firstBoughtAt ??= tx.occurredAt;
        break;
      }
      case "investment_sell": {
        if (qty.gt(p.quantity)) {
          throw new Error(`מכירה של ${qty.toString()} יחידות ${inv.symbol} גדולה מהכמות המוחזקת (${p.quantity.toString()})`);
        }
        const share = p.quantity.isZero() ? ZERO : qty.div(p.quantity);
        const removedNative = p.costNative.times(share);
        const removedBase = p.costBase.times(share).toDecimalPlaces(2);
        const proceedsBase = D(tx.amount).times(fx).toDecimalPlaces(2);
        const gain = proceedsBase.minus(removedBase);
        p.quantity = p.quantity.minus(qty);
        p.costNative = p.costNative.minus(removedNative);
        p.costBase = p.costBase.minus(removedBase);
        p.realizedBase = p.realizedBase.plus(gain);
        p.feesBase = p.feesBase.plus(fee.times(fx));
        feesBase = feesBase.plus(fee.times(fx));
        realizedBase = realizedBase.plus(gain);
        soldCostBase = soldCostBase.plus(removedBase);
        if (p.quantity.isZero()) {
          p.costNative = ZERO;
          p.costBase = ZERO;
        }
        break;
      }
      case "dividend": {
        const amt = D(tx.amount).times(fx);
        p.dividendsBase = p.dividendsBase.plus(amt);
        dividendsBase = dividendsBase.plus(amt);
        break;
      }
      case "stock_split": {
        const from = D(inv.splitFrom ?? "1");
        const to = D(inv.splitTo ?? "1");
        if (from.lte(0) || to.lte(0)) throw new Error("יחס פיצול לא תקין");
        p.quantity = p.quantity.times(to).div(from);
        break;
      }
      default:
        break;
    }
  }
  return { positions, realizedBase, dividendsBase, feesBase, soldCostBase };
}

/** Cost basis to remove when selling `quantity` units, using average cost before the sale. */
export function saleCostBasis(
  txs: Transaction[],
  brokerageAccountId: string,
  securityId: string,
  quantity: Decimal.Value,
  asOf: string,
  excludeTxId?: string,
): { native: Decimal; base: Decimal; available: Decimal } {
  const { positions } = computePortfolio(txs, { asOf, excludeTxId });
  const p = positions.get(positionKey(brokerageAccountId, securityId));
  const qty = D(quantity);
  if (!p || qty.gt(p.quantity)) throw new Error("הכמות למכירה גדולה מהכמות המוחזקת");
  const share = qty.div(p.quantity);
  return { native: p.costNative.times(share), base: p.costBase.times(share).toDecimalPlaces(2), available: p.quantity };
}

export interface Quote {
  symbol: string;
  price: Decimal;
  previousClose: Decimal | null;
  currency: string;
  asOf: string;
  delayed: boolean;
  source: string;
}

export interface HoldingView {
  key: string;
  brokerageAccountId: string;
  security: Security | null;
  symbol: string;
  currency: string;
  quantity: Decimal;
  avgPrice: Decimal;
  price: Decimal | null;
  priceAsOf: string | null;
  priceDelayed: boolean;
  marketValueNative: Decimal | null;
  marketValueBase: Decimal;
  costBase: Decimal;
  unrealizedBase: Decimal;
  unrealizedPct: Decimal;
  dailyChangeBase: Decimal | null;
  dailyChangePct: Decimal | null;
  weight: Decimal;
  hasPrice: boolean;
}

export interface PortfolioSummary {
  holdings: HoldingView[];
  marketValueBase: Decimal;
  costBase: Decimal;
  unrealizedBase: Decimal;
  realizedBase: Decimal;
  dividendsBase: Decimal;
  feesBase: Decimal;
  dailyChangeBase: Decimal;
  totalReturnBase: Decimal;
  totalReturnPct: Decimal;
  cashBase: Decimal;
  missingPrices: string[];
}

export function fxToBase(fx: Map<string, Decimal>, currency: string): Decimal {
  if (currency === BASE_CURRENCY) return D(1);
  const r = fx.get(currency);
  if (!r) throw new Error(`חסר שער המרה עבור ${currency}`);
  return r;
}

/**
 * Value positions at the latest quotes. When a quote is missing the
 * holding is valued at cost and flagged — never at an invented price.
 */
export function summarizePortfolio(
  ledger: PortfolioLedger,
  quotes: Map<string, Quote>,
  fx: Map<string, Decimal>,
  securities: Map<string, Security>,
  brokerageCashBase: Decimal = ZERO,
): PortfolioSummary {
  const holdings: HoldingView[] = [];
  const missing: string[] = [];
  let mv = ZERO;
  let cost = ZERO;
  let daily = ZERO;

  for (const [key, p] of ledger.positions) {
    if (p.quantity.isZero()) continue;
    const q = quotes.get(p.symbol);
    const rate = (() => {
      try {
        return fxToBase(fx, p.currency);
      } catch {
        return null;
      }
    })();
    let mvNative: Decimal | null = null;
    let mvBase = p.costBase;
    let dailyBase: Decimal | null = null;
    let dailyPct: Decimal | null = null;
    if (q && rate) {
      mvNative = q.price.times(p.quantity);
      mvBase = mvNative.times(rate);
      if (q.previousClose && !q.previousClose.isZero()) {
        dailyBase = q.price.minus(q.previousClose).times(p.quantity).times(rate);
        dailyPct = q.price.div(q.previousClose).minus(1);
        daily = daily.plus(dailyBase);
      }
    } else {
      missing.push(p.symbol);
    }
    mv = mv.plus(mvBase);
    cost = cost.plus(p.costBase);
    const unrealized = mvBase.minus(p.costBase);
    holdings.push({
      key,
      brokerageAccountId: p.brokerageAccountId,
      security: securities.get(p.securityId) ?? null,
      symbol: p.symbol,
      currency: p.currency,
      quantity: p.quantity,
      avgPrice: p.quantity.isZero() ? ZERO : p.costNative.div(p.quantity),
      price: q?.price ?? null,
      priceAsOf: q?.asOf ?? null,
      priceDelayed: q?.delayed ?? false,
      marketValueNative: mvNative,
      marketValueBase: mvBase,
      costBase: p.costBase,
      unrealizedBase: unrealized,
      unrealizedPct: p.costBase.isZero() ? ZERO : unrealized.div(p.costBase),
      dailyChangeBase: dailyBase,
      dailyChangePct: dailyPct,
      weight: ZERO,
      hasPrice: Boolean(q && rate),
    });
  }
  for (const h of holdings) h.weight = mv.isZero() ? ZERO : h.marketValueBase.div(mv);
  holdings.sort((a, b) => b.marketValueBase.comparedTo(a.marketValueBase));

  const unrealized = mv.minus(cost);
  const totalReturn = unrealized.plus(ledger.realizedBase).plus(ledger.dividendsBase);
  const capital = cost.plus(ledger.soldCostBase);
  return {
    holdings,
    marketValueBase: mv,
    costBase: cost,
    unrealizedBase: unrealized,
    realizedBase: ledger.realizedBase,
    dividendsBase: ledger.dividendsBase,
    feesBase: ledger.feesBase,
    dailyChangeBase: daily,
    totalReturnBase: totalReturn,
    totalReturnPct: capital.isZero() ? ZERO : totalReturn.div(capital),
    cashBase: brokerageCashBase,
    missingPrices: missing,
  };
}

export interface AllocationSlice {
  key: string;
  label: string;
  valueBase: Decimal;
  weight: Decimal;
}

export function allocationBy(
  summary: PortfolioSummary,
  dim: "holding" | "type" | "sector" | "country" | "currency" | "account",
  accountNames: Map<string, string> = new Map(),
): AllocationSlice[] {
  const typeLabels: Record<string, string> = { stock: "מניות", etf: "קרנות סל", fund: "קרנות", bond: "אג״ח", crypto: "קריפטו", other: "אחר" };
  const groups = new Map<string, { label: string; value: Decimal }>();
  for (const h of summary.holdings) {
    let key: string;
    let label: string;
    switch (dim) {
      case "holding":
        key = h.symbol;
        label = h.security?.name ?? h.symbol;
        break;
      case "type":
        key = h.security?.type ?? "other";
        label = typeLabels[key] ?? key;
        break;
      case "sector":
        key = h.security?.sector ?? "unknown";
        label = h.security?.sector ?? "לא ידוע";
        break;
      case "country":
        key = h.security?.country ?? "unknown";
        label = h.security?.country ?? "לא ידוע";
        break;
      case "currency":
        key = h.currency;
        label = h.currency;
        break;
      case "account":
        key = h.brokerageAccountId;
        label = accountNames.get(h.brokerageAccountId) ?? "חשבון";
        break;
    }
    const g = groups.get(key) ?? { label, value: ZERO };
    g.value = g.value.plus(h.marketValueBase);
    groups.set(key, g);
  }
  const total = summary.marketValueBase;
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, valueBase: g.value, weight: total.isZero() ? ZERO : g.value.div(total) }))
    .sort((a, b) => b.valueBase.comparedTo(a.valueBase));
}

/** Price at or before `date` from an ascending price history. */
export function priceAt(history: { date: string; close: string }[], date: string): Decimal | null {
  let lo = 0;
  let hi = history.length - 1;
  let found: string | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const point = history[mid]!;
    if (point.date.slice(0, 10) <= date) {
      found = point.close;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found === null ? null : D(found);
}

/**
 * Portfolio value and invested capital over time. Deposits increase
 * invested capital, never "returns": the gap between the two lines is the gain.
 */
export function portfolioSeries(
  txs: Transaction[],
  dates: string[],
  history: Map<string, { date: string; close: string }[]>,
  fx: Map<string, Decimal>,
): { date: string; value: Decimal; invested: Decimal; complete: boolean }[] {
  return dates.map((date) => {
    const ledger = computePortfolio(txs, { asOf: `${date}T23:59:59.999Z` });
    let value = ZERO;
    let invested = ZERO;
    let complete = true;
    for (const p of ledger.positions.values()) {
      if (p.quantity.isZero()) continue;
      invested = invested.plus(p.costBase);
      const h = history.get(p.symbol);
      const price = h ? priceAt(h, date) : null;
      let rate: Decimal | null = null;
      try {
        rate = fxToBase(fx, p.currency);
      } catch {
        rate = null;
      }
      if (price && rate) value = value.plus(price.times(p.quantity).times(rate));
      else {
        complete = false;
        value = value.plus(p.costBase);
      }
    }
    return { date, value, invested, complete };
  });
}
