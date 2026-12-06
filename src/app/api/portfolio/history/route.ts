import { NextResponse, type NextRequest } from "next/server";
import { addMonths, bucketLabel, eachDay } from "@/lib/domain/periods";
import { computePortfolio, fxToBase, priceAt } from "@/lib/domain/portfolio";
import { D, ZERO } from "@/lib/money";
import { getContext } from "@/lib/server/session";
import { getHistory, marketConfigured, type HistoryRange } from "@/lib/server/market";
import { loadFinance, loadPortfolio } from "@/lib/server/services/overview";

const START: Record<string, (today: string) => string> = {
  "1M": (t) => addMonths(t, -1),
  "6M": (t) => addMonths(t, -6),
  YTD: (t) => `${t.slice(0, 4)}-01-01`,
  "1Y": (t) => addMonths(t, -12),
  "5Y": (t) => addMonths(t, -60),
  MAX: () => "1900-01-01",
};

/**
 * Portfolio value vs invested capital over time. Intraday ranges (1D/5D)
 * use intraday quotes on current holdings. Deposits move the "invested"
 * line, never the return.
 */
export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const range = (req.nextUrl.searchParams.get("range") ?? "6M") as HistoryRange;
  const fin = await loadFinance(ctx);
  const pv = await loadPortfolio(ctx, fin, { quotes: false });
  const txs = fin.transactions.filter((t) => t.investment && t.status === "posted");
  if (!txs.length) return NextResponse.json({ points: [], connected: marketConfigured() });
  const ledger = computePortfolio(fin.transactions);
  const open = [...ledger.positions.values()].filter((p) => !p.quantity.isZero());
  const connected = marketConfigured();

  if (range === "1D" || range === "5D") {
    if (!connected) return NextResponse.json({ points: [], connected });
    const hist = await Promise.all(open.map((p) => getHistory(ctx.system, p.symbol, range).catch(() => [])));
    const stamps = [...new Set(hist.flat().map((h) => h.date))].sort();
    const invested = open.reduce((a, p) => a.plus(p.costBase), ZERO);
    const points = stamps.map((ts) => {
      let v = ZERO;
      open.forEach((p, i) => {
        const px = priceAt(hist[i]!.map((h) => ({ date: h.date, close: h.close })), ts);
        let rate = D(1);
        try {
          rate = fxToBase(pv.fx, p.currency);
        } catch {
          /* keep 1 */
        }
        v = v.plus(px ? px.times(p.quantity).times(rate) : p.costBase);
      });
      return { date: ts, label: ts.slice(11, 16) || ts.slice(5, 10), value: v.toDecimalPlaces(0).toNumber(), value2: invested.toDecimalPlaces(0).toNumber() };
    });
    return NextResponse.json({ points, connected });
  }

  const first = txs.reduce((a, t) => (t.occurredAt < a ? t.occurredAt : a), txs[0]!.occurredAt).slice(0, 10);
  const startFn = START[range] ?? START["6M"]!;
  const start = startFn(fin.today) < first ? first : startFn(fin.today);
  const days = eachDay(start, fin.today);
  const step = Math.max(1, Math.ceil(days.length / 90));
  const dates = days.filter((_, i) => i % step === 0);
  if (dates[dates.length - 1] !== fin.today) dates.push(fin.today);
  const symbols = [...new Set(txs.map((t) => t.investment!.symbol))];
  const histRange: HistoryRange = range === "5Y" || range === "MAX" ? "5Y" : "1Y";
  const history = new Map<string, { date: string; close: string }[]>();
  if (connected) {
    const all = await Promise.all(symbols.map((s) => getHistory(ctx.system, s, histRange, !ctx.demo).catch(() => [])));
    symbols.forEach((s, i) => history.set(s, all[i]!.map((p) => ({ date: p.date.slice(0, 10), close: p.close }))));
  }
  const { portfolioSeries } = await import("@/lib/domain/portfolio");
  const series = portfolioSeries(fin.transactions, dates, history, pv.fx);
  return NextResponse.json({
    connected,
    complete: series.every((s) => s.complete),
    points: series.map((s) => ({ date: s.date, label: bucketLabel(s.date, "day"), value: s.value.toDecimalPlaces(0).toNumber(), value2: s.invested.toDecimalPlaces(0).toNumber() })),
  });
}
