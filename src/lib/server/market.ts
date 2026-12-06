import "server-only";
import { env } from "@/lib/env";
import { D } from "@/lib/money";
import type { Quote } from "@/lib/domain/portfolio";
import type { PricePoint, Security } from "@/lib/domain/types";
import type { SystemStore } from "./store/types";

/**
 * Market data via Twelve Data (provider chosen in docs/ARCHITECTURE.md).
 * The key never leaves the server. Responses are cached in memory and daily
 * closes are persisted to market_prices. No key → no prices, and the UI says
 * so. Prices are never fabricated.
 */

const BASE = "https://api.twelvedata.com";
const memo = new Map<string, { at: number; value: unknown }>();

export const marketConfigured = () => Boolean(env.twelveDataKey);

async function td<T>(path: string, params: Record<string, string>, ttlMs: number): Promise<T | null> {
  if (!env.twelveDataKey) return null;
  const qs = new URLSearchParams({ ...params, apikey: env.twelveDataKey }).toString();
  const key = `${path}?${new URLSearchParams(params).toString()}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  try {
    const res = await fetch(`${BASE}${path}?${qs}`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { status?: string; code?: number };
    if (json.status === "error" || (json.code && json.code >= 400)) return null;
    memo.set(key, { at: Date.now(), value: json });
    return json as T;
  } catch {
    return null;
  }
}

interface TdQuote {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  datetime: string;
  timestamp?: number;
  close: string;
  previous_close: string;
  change: string;
  percent_change: string;
  volume?: string;
  is_market_open?: boolean;
  fifty_two_week?: { low: string; high: string };
}

export interface QuoteDetails extends Quote {
  name: string;
  exchange: string;
  isMarketOpen: boolean | null;
  volume: string | null;
  week52Low: string | null;
  week52High: string | null;
}

export async function getQuote(symbol: string): Promise<QuoteDetails | null> {
  const q = await td<TdQuote>("/quote", { symbol }, 60_000);
  if (!q?.close) return null;
  return {
    symbol,
    price: D(q.close),
    previousClose: q.previous_close ? D(q.previous_close) : null,
    currency: q.currency || "USD",
    asOf: q.timestamp ? new Date(q.timestamp * 1000).toISOString() : q.datetime,
    // Twelve Data's Basic plan is real-time for US equities but may be delayed elsewhere.
    delayed: true,
    source: "Twelve Data",
    name: q.name,
    exchange: q.exchange,
    isMarketOpen: q.is_market_open ?? null,
    volume: q.volume ?? null,
    week52Low: q.fifty_two_week?.low ?? null,
    week52High: q.fifty_two_week?.high ?? null,
  };
}

export async function getQuotes(symbols: string[]): Promise<Map<string, QuoteDetails>> {
  const out = new Map<string, QuoteDetails>();
  const results = await Promise.all(symbols.map((s) => getQuote(s)));
  results.forEach((q, i) => q && out.set(symbols[i]!, q));
  return out;
}

export type HistoryRange = "1D" | "5D" | "1M" | "6M" | "YTD" | "1Y" | "5Y" | "MAX";

const RANGE_PARAMS: Record<HistoryRange, { interval: string; outputsize: string }> = {
  "1D": { interval: "5min", outputsize: "90" },
  "5D": { interval: "30min", outputsize: "70" },
  "1M": { interval: "1day", outputsize: "23" },
  "6M": { interval: "1day", outputsize: "130" },
  YTD: { interval: "1day", outputsize: "260" },
  "1Y": { interval: "1day", outputsize: "260" },
  "5Y": { interval: "1week", outputsize: "262" },
  MAX: { interval: "1month", outputsize: "400" },
};

export async function getHistory(system: SystemStore | null, symbol: string, range: HistoryRange, canWrite = false): Promise<PricePoint[]> {
  const p = RANGE_PARAMS[range];
  const res = await td<{ values?: { datetime: string; close: string }[] }>("/time_series", { symbol, ...p, order: "ASC" }, range === "1D" ? 120_000 : 3_600_000);
  let points: PricePoint[] = (res?.values ?? []).map((v) => ({ symbol, date: v.datetime, close: v.close }));
  if (range === "YTD") {
    const y = `${new Date().getUTCFullYear()}-01-01`;
    points = points.filter((x) => x.date >= y);
  }
  if (points.length && system && canWrite && p.interval === "1day") {
    await system.savePrices(points.map((x) => ({ ...x, date: x.date.slice(0, 10), source: "twelvedata" }))).catch(() => undefined);
  }
  if (!points.length && system && p.interval === "1day") {
    // Fall back to cached closes, clearly older data.
    const from = new Date(Date.now() - Number(p.outputsize) * 1.5 * 86_400_000).toISOString().slice(0, 10);
    points = await system.getPriceHistory(symbol, from).catch(() => []);
  }
  return points;
}

/** Daily closes for portfolio history (cached; one request per symbol per hour). */
export async function getDailyHistory(system: SystemStore, symbol: string, canWrite: boolean) {
  const pts = await getHistory(system, symbol, "1Y", canWrite);
  return pts.map((p) => ({ date: p.date.slice(0, 10), close: p.close }));
}

export async function searchSymbols(query: string): Promise<{ symbol: string; name: string; exchange: string; currency: string; type: string; country: string }[]> {
  const res = await td<{ data?: { symbol: string; instrument_name: string; exchange: string; currency: string; instrument_type: string; country: string }[] }>(
    "/symbol_search",
    { symbol: query, outputsize: "10" },
    600_000,
  );
  return (res?.data ?? []).map((d) => ({ symbol: d.symbol, name: d.instrument_name, exchange: d.exchange, currency: d.currency, type: d.instrument_type, country: d.country }));
}

export interface SecurityProfile {
  sector: string | null;
  industry: string | null;
  description: string | null;
  website: string | null;
  country: string | null;
  type: string | null;
}

export async function getProfile(symbol: string): Promise<SecurityProfile | null> {
  const p = await td<{ sector?: string; industry?: string; description?: string; website?: string; country?: string; type?: string }>("/profile", { symbol }, 86_400_000);
  if (!p) return null;
  return { sector: p.sector ?? null, industry: p.industry ?? null, description: p.description ?? null, website: p.website ?? null, country: p.country ?? null, type: p.type ?? null };
}

export interface SecurityStats {
  marketCap: string | null;
  peRatio: string | null;
  dividendYield: string | null;
}

export async function getStatistics(symbol: string): Promise<SecurityStats | null> {
  const s = await td<{ statistics?: { valuations_metrics?: { market_capitalization?: number; trailing_pe?: number }; dividends_and_splits?: { forward_annual_dividend_yield?: number } } }>(
    "/statistics",
    { symbol },
    86_400_000,
  );
  if (!s?.statistics) return null;
  const v = s.statistics.valuations_metrics;
  const d = s.statistics.dividends_and_splits;
  return {
    marketCap: v?.market_capitalization ? String(v.market_capitalization) : null,
    peRatio: v?.trailing_pe ? String(v.trailing_pe) : null,
    dividendYield: d?.forward_annual_dividend_yield !== undefined && d.forward_annual_dividend_yield !== null ? String(d.forward_annual_dividend_yield) : null,
  };
}

export function mapInstrumentType(t: string | null | undefined): Security["type"] {
  const s = (t ?? "").toLowerCase();
  if (s.includes("etf")) return "etf";
  if (s.includes("fund")) return "fund";
  if (s.includes("bond")) return "bond";
  if (s.includes("crypto") || s.includes("digital")) return "crypto";
  if (s.includes("stock") || s.includes("equity")) return "stock";
  return "other";
}
