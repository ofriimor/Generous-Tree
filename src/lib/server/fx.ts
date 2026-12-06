import "server-only";
import { D, Decimal } from "@/lib/money";
import { BASE_CURRENCY, type Transaction } from "@/lib/domain/types";
import type { SystemStore } from "./store/types";

/**
 * Exchange rates: official Bank of Israel representative rates (free,
 * public API), cached in exchange_rates. Never invented — if no rate can be
 * found the caller must ask the user for one.
 */

const BOI_LATEST = "https://boi.org.il/PublicApi/GetExchangeRates";
const BOI_SERIES = "https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/";

export interface FxQuote {
  rate: Decimal;
  date: string;
  source: "boi" | "cache" | "last_transaction";
  stale: boolean;
}

async function fetchJson(url: string, timeoutMs = 4000): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" }, next: { revalidate: 3600 } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchBoiLatest(): Promise<Map<string, { rate: Decimal; date: string }>> {
  const json = (await fetchJson(BOI_LATEST)) as { exchangeRates?: { key: string; currentExchangeRate: number; unit: number; lastUpdate: string }[] };
  const out = new Map<string, { rate: Decimal; date: string }>();
  for (const r of json.exchangeRates ?? []) {
    if (!r.key || !r.currentExchangeRate) continue;
    out.set(r.key.toUpperCase(), { rate: D(String(r.currentExchangeRate)).div(r.unit || 1), date: String(r.lastUpdate).slice(0, 10) });
  }
  return out;
}

async function fetchBoiOnDate(currency: string, date: string): Promise<{ rate: Decimal; date: string } | null> {
  // Look back a week to cover weekends and holidays (no rate is published then).
  const start = new Date(new Date(`${date}T00:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  const url = `${BOI_SERIES}RER_${currency}_ILS?startperiod=${start}&endperiod=${date}&format=csv`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), next: { revalidate: 86400 } });
  if (!res.ok) return null;
  const lines = (await res.text()).trim().split(/\r?\n/);
  const header = lines[0]?.split(",") ?? [];
  const ti = header.indexOf("TIME_PERIOD");
  const vi = header.indexOf("OBS_VALUE");
  if (ti < 0 || vi < 0) return null;
  let best: { rate: Decimal; date: string } | null = null;
  for (const line of lines.slice(1)) {
    const cols = line.split(",");
    const d = cols[ti];
    const v = cols[vi];
    if (!d || !v || d > date) continue;
    if (!best || d > best.date) best = { rate: D(v), date: d };
  }
  return best;
}

export async function fxRateFor(system: SystemStore, currency: string, date: string, canWrite: boolean): Promise<FxQuote | null> {
  if (currency === BASE_CURRENCY) return { rate: D(1), date, source: "cache", stale: false };
  const cached = await system.getFxRate(currency, date).catch(() => null);
  if (cached && cached.date === date) return { rate: D(cached.rate), date: cached.date, source: "cache", stale: false };
  try {
    const today = new Date().toISOString().slice(0, 10);
    const fresh = date >= today ? (await fetchBoiLatest()).get(currency) ?? null : await fetchBoiOnDate(currency, date);
    if (fresh) {
      if (canWrite) await system.saveFxRate(currency, fresh.date, fresh.rate.toString(), "boi").catch(() => undefined);
      return { rate: fresh.rate, date: fresh.date, source: "boi", stale: false };
    }
  } catch {
    // network failure: fall through to cache
  }
  if (cached) return { rate: D(cached.rate), date: cached.date, source: "cache", stale: true };
  return null;
}

/** Current rates for valuation, falling back to the user's most recent transaction rate (labeled stale). */
export async function currentFx(system: SystemStore, currencies: Iterable<string>, txs: Transaction[], canWrite: boolean) {
  const today = new Date().toISOString().slice(0, 10);
  const rates = new Map<string, Decimal>();
  const meta = new Map<string, FxQuote>();
  for (const cur of new Set(currencies)) {
    if (cur === BASE_CURRENCY) continue;
    let q = await fxRateFor(system, cur, today, canWrite);
    if (!q) {
      const last = txs.filter((t) => t.currency === cur && D(t.fxRate).gt(0) && !D(t.fxRate).eq(1)).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
      if (last) q = { rate: D(last.fxRate), date: last.occurredAt.slice(0, 10), source: "last_transaction", stale: true };
    }
    if (q) {
      rates.set(cur, q.rate);
      meta.set(cur, q);
    }
  }
  return { rates, meta };
}
