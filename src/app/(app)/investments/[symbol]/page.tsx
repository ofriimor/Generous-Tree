import { notFound } from "next/navigation";
import { computePortfolio, fxToBase } from "@/lib/domain/portfolio";
import { D, toMoneyString, ZERO } from "@/lib/money";
import { getProfile, getQuote, getStatistics, marketConfigured } from "@/lib/server/market";
import { requireOnboarded } from "@/lib/server/session";
import { loadFinance, loadPortfolio } from "@/lib/server/services/overview";
import { txViews } from "@/lib/server/views";
import { SecurityView } from "./security-view";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  return { title: decodeURIComponent((await params).symbol).toUpperCase() };
}

export default async function SecurityPage({ params }: { params: Promise<{ symbol: string }> }) {
  const symbol = decodeURIComponent((await params).symbol).toUpperCase();
  if (!/^[A-Z0-9.\-:]{1,20}$/.test(symbol)) notFound();
  const ctx = await requireOnboarded();
  const fin = await loadFinance(ctx);
  const sec = await ctx.system.getSecurityBySymbol(symbol);
  const txs = fin.transactions.filter((t) => t.investment?.symbol === symbol);
  if (!sec && !txs.length) notFound();
  const pv = await loadPortfolio(ctx, fin, { quotes: false });
  const [quote, profile, stats] = await Promise.all([getQuote(symbol), getProfile(symbol), getStatistics(symbol)]);

  const positions = [...computePortfolio(fin.transactions).positions.values()].filter((p) => p.symbol === symbol);
  const qty = positions.reduce((a, p) => a.plus(p.quantity), ZERO);
  const costNative = positions.reduce((a, p) => a.plus(p.costNative), ZERO);
  const costBase = positions.reduce((a, p) => a.plus(p.costBase), ZERO);
  const currency = quote?.currency ?? sec?.currency ?? positions[0]?.currency ?? "USD";
  let rate = D(1);
  try {
    rate = fxToBase(pv.fx, currency);
  } catch {
    /* keep 1 */
  }
  const valueBase = quote ? quote.price.times(qty).times(rate) : costBase;
  const totalValue = pv.summary.marketValueBase.isZero() ? null : pv.summary.marketValueBase;
  // Portfolio weight uses the same valuation basis as the portfolio summary.
  const holding = pv.summary.holdings.filter((h) => h.symbol === symbol);
  const weight = totalValue && holding.length ? holding.reduce((a, h) => a.plus(h.marketValueBase), ZERO).div(totalValue).toNumber() : null;

  return (
    <SecurityView
      symbol={symbol}
      name={quote?.name || sec?.name || symbol}
      type={sec?.type ?? null}
      exchange={quote?.exchange || sec?.exchange || null}
      currency={currency}
      connected={marketConfigured()}
      quote={
        quote
          ? {
              price: quote.price.toFixed(2),
              change: quote.previousClose ? quote.price.minus(quote.previousClose).toFixed(2) : null,
              changePct: quote.previousClose ? quote.price.div(quote.previousClose).minus(1).toFixed(4) : null,
              asOf: quote.asOf,
              open: quote.isMarketOpen,
              volume: quote.volume,
              low52: quote.week52Low,
              high52: quote.week52High,
            }
          : null
      }
      position={
        qty.gt(0)
          ? {
              quantity: qty.toString(),
              avgPrice: qty.isZero() ? "0" : costNative.div(qty).toFixed(2),
              valueBase: toMoneyString(valueBase),
              costBase: toMoneyString(costBase),
              unrealized: toMoneyString(valueBase.minus(costBase)),
              unrealizedPct: costBase.isZero() ? "0" : valueBase.minus(costBase).div(costBase).toFixed(4),
              weight,
              valuedAtCost: !quote,
            }
          : null
      }
      profile={profile}
      stats={stats}
      sector={profile?.sector ?? sec?.sector ?? null}
      transactions={txViews(txs, fin.accounts, fin.categories)}
    />
  );
}
