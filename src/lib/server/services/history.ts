import "server-only";
import { addDays, addMonths, bucketLabel, eachDay, localDate } from "@/lib/domain/periods";
import { computePortfolio, portfolioSeries } from "@/lib/domain/portfolio";
import { netWorthSeries } from "@/lib/domain/reports";
import { Decimal } from "@/lib/money";
import { getDailyHistory } from "../market";
import type { AppContext } from "../session";
import type { Finance, PortfolioView } from "./overview";

export type NwRange = "1m" | "3m" | "6m" | "1y" | "all";

function sampleDates(start: string, end: string, maxPoints: number): string[] {
  const days = eachDay(start, end);
  if (days.length <= maxPoints) return days;
  const step = Math.ceil(days.length / maxPoints);
  const out = days.filter((_, i) => i % step === 0);
  if (out[out.length - 1] !== end) out.push(end);
  return out;
}

/**
 * Net-worth history. Cash balances come from the ledger; investments use
 * market history when available and cost basis otherwise (flagged).
 */
export async function netWorthHistory(ctx: AppContext, fin: Finance, pv: PortfolioView) {
  const today = fin.today;
  const first = fin.transactions.length ? localDate(fin.transactions.reduce((a, t) => (t.occurredAt < a ? t.occurredAt : a), fin.transactions[0]!.occurredAt)) : today;
  const symbols = [...new Set(fin.transactions.filter((t) => t.investment).map((t) => t.investment!.symbol))];
  const history = new Map<string, { date: string; close: string }[]>();
  if (pv.marketConnected) {
    const all = await Promise.all(symbols.map((s) => getDailyHistory(ctx.system, s, !ctx.demo).catch(() => [])));
    symbols.forEach((s, i) => history.set(s, all[i]!));
  }
  const investedAt = (date: string) => {
    const [p] = portfolioSeries(fin.transactions, [date], history, pv.fx);
    return p ? p.value : null;
  };
  const hasInvestments = computePortfolio(fin.transactions).positions.size > 0;

  const ranges: Record<NwRange, string> = {
    "1m": addMonths(today, -1),
    "3m": addMonths(today, -3),
    "6m": addMonths(today, -6),
    "1y": addMonths(today, -12),
    all: first < addMonths(today, -1) ? first : addMonths(today, -1),
  };
  const out = {} as Record<NwRange, { date: string; label: string; value: number }[]>;
  for (const [k, start] of Object.entries(ranges) as [NwRange, string][]) {
    const s = start < first ? first : start;
    const dates = sampleDates(s > today ? today : s, today, k === "1m" ? 31 : 60);
    const series = netWorthSeries(fin, dates, hasInvestments ? investedAt : undefined);
    out[k] = series.map((p) => ({ date: p.date, label: bucketLabel(p.date, "day"), value: p.value.toDecimalPlaces(0).toNumber() }));
  }
  const prevMonthEnd = addDays(`${today.slice(0, 7)}-01`, -1);
  const [prev, now] = netWorthSeries(fin, [prevMonthEnd < first ? first : prevMonthEnd, today], hasInvestments ? investedAt : undefined);
  const change = prev && now ? now.value.minus(prev.value) : new Decimal(0);
  return { series: out, changeSincePrevMonth: change, usesCostForInvestments: hasInvestments && history.size === 0 };
}
