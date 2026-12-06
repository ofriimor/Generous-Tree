import Decimal from "decimal.js";

/**
 * All ledger arithmetic goes through Decimal. Values cross boundaries
 * (DB, API, UI state) as decimal strings, never as floats.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });

export { Decimal };
export type DecimalString = string;

export const ZERO = new Decimal(0);

export function D(value: Decimal.Value | null | undefined): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  return new Decimal(value);
}

export function sum(values: Iterable<Decimal.Value>): Decimal {
  let total = new Decimal(0);
  for (const v of values) total = total.plus(v);
  return total;
}

/** Round to currency minor units (2 dp) and return a string for storage. */
export function toMoneyString(value: Decimal.Value): DecimalString {
  return D(value).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN).toFixed(2);
}

export function toQtyString(value: Decimal.Value): DecimalString {
  return D(value).toDecimalPlaces(10).toString();
}

/** Parse user-entered amounts like "1,234.50", "₪ 99", "-12.3". Returns null if invalid. */
export function parseAmount(input: string | number | null | undefined): Decimal | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? new Decimal(input) : null;
  const cleaned = input
    .replace(/[‎‏‪-‮]/g, "")
    .replace(/[₪$€£]|ILS|USD|EUR|GBP|ש"ח|ש״ח/gi, "")
    .replace(/,/g, "")
    .replace(/\s+/g, "")
    .trim();
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return new Decimal(cleaned);
}

const formatterCache = new Map<string, Intl.NumberFormat>();
function fmt(currency: string, fractionDigits: number, signDisplay: "auto" | "exceptZero" = "auto") {
  const key = `${currency}|${fractionDigits}|${signDisplay}`;
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("he-IL", {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
      signDisplay,
    });
    formatterCache.set(key, f);
  }
  return f;
}

/** Display-only formatting. Converting to Number here is safe: no arithmetic follows. */
export function formatMoney(
  value: Decimal.Value,
  currency = "ILS",
  opts: { decimals?: number; signed?: boolean } = {},
): string {
  const d = D(value);
  const decimals = opts.decimals ?? (d.abs().gte(1000) ? 0 : 2);
  return fmt(currency, decimals, opts.signed ? "exceptZero" : "auto").format(d.toNumber());
}

export function formatPercent(value: Decimal.Value, opts: { signed?: boolean; decimals?: number } = {}): string {
  const n = D(value).toNumber();
  return new Intl.NumberFormat("he-IL", {
    style: "percent",
    minimumFractionDigits: opts.decimals ?? 1,
    maximumFractionDigits: opts.decimals ?? 1,
    signDisplay: opts.signed ? "exceptZero" : "auto",
  }).format(n);
}

export function formatNumber(value: Decimal.Value, decimals = 0): string {
  return new Intl.NumberFormat("he-IL", { maximumFractionDigits: decimals }).format(D(value).toNumber());
}
