import "server-only";
import { generateInsights } from "@/lib/domain/insights";
import { computeBalances, type AccountBalance } from "@/lib/domain/ledger";
import { localDate } from "@/lib/domain/periods";
import { computePortfolio, summarizePortfolio, type PortfolioSummary, type Quote } from "@/lib/domain/portfolio";
import { netWorth, type FinanceData, type NetWorth } from "@/lib/domain/reports";
import type { FinancialProfile, Goal, Insight, Security } from "@/lib/domain/types";
import { Decimal, sum, ZERO } from "@/lib/money";
import { currentFx, type FxQuote } from "../fx";
import { getQuotes, marketConfigured } from "../market";
import type { AppContext } from "../session";

export interface Finance extends FinanceData {
  profile: FinancialProfile;
  goals: Goal[];
  balances: Map<string, AccountBalance>;
  today: string;
}

export async function loadFinance(ctx: AppContext): Promise<Finance> {
  const [profile, accounts, transactions, entries, categories, budgets, goals] = await Promise.all([
    ctx.store.getProfile(),
    ctx.store.listAccounts(),
    ctx.store.listTransactions(),
    ctx.store.listEntries(),
    ctx.store.listCategories(),
    ctx.store.listBudgets(),
    ctx.store.listGoals(),
  ]);
  if (!profile) throw new Error("profile missing");
  return {
    profile,
    accounts,
    transactions,
    entries,
    categories,
    budgets,
    goals,
    balances: computeBalances(accounts, entries),
    today: localDate(new Date()),
  };
}

export interface PortfolioView {
  summary: PortfolioSummary;
  quotes: Map<string, Quote>;
  fx: Map<string, Decimal>;
  fxMeta: Map<string, FxQuote>;
  securities: Map<string, Security>;
  marketConnected: boolean;
}

export async function loadPortfolio(ctx: AppContext, fin: Finance, opts: { quotes?: boolean } = {}): Promise<PortfolioView> {
  const ledger = computePortfolio(fin.transactions);
  const open = [...ledger.positions.values()].filter((p) => !p.quantity.isZero());
  const symbols = [...new Set(open.map((p) => p.symbol))];
  const [securities, quotes] = await Promise.all([
    ctx.system.listSecurities().catch(() => [] as Security[]),
    opts.quotes === false || !symbols.length ? Promise.resolve(new Map()) : getQuotes(symbols),
  ]);
  const currencies = [...open.map((p) => p.currency), ...fin.accounts.map((a) => a.currency)];
  const { rates, meta } = await currentFx(ctx.system, currencies, fin.transactions, !ctx.demo);
  const brokerCash = sum(fin.accounts.filter((a) => a.type === "brokerage").map((a) => fin.balances.get(a.id)?.cashBase ?? ZERO));
  const secMap = new Map(securities.map((s) => [s.id, s]));
  const summary = summarizePortfolio(ledger, quotes as Map<string, Quote>, rates, secMap, brokerCash);
  return { summary, quotes: quotes as Map<string, Quote>, fx: rates, fxMeta: meta, securities: secMap, marketConnected: marketConfigured() };
}

export function computeNetWorth(fin: Finance, pv: PortfolioView): NetWorth {
  return netWorth(fin.accounts, fin.balances, pv.summary, pv.fx);
}

/** Run the deterministic insights engine and store new findings (de-duplicated by key). */
export async function refreshInsights(ctx: AppContext, fin: Finance, pv: PortfolioView | null): Promise<Insight[]> {
  const drafts = generateInsights(fin, fin.today, { goals: fin.goals, portfolio: pv?.summary ?? null, enabledTypes: fin.profile.insightPreferences });
  const now = new Date().toISOString();
  await ctx.store.upsertInsights(drafts.map((d) => ({ ...d, id: crypto.randomUUID(), userId: ctx.userId, status: "new", createdAt: now })));
  const all = await ctx.store.listInsights();
  const liveKeys = new Set(drafts.map((d) => d.key));
  // Only show insights that still hold for the current data, or that the user saved.
  const rank = { attention: 0, positive: 1, info: 2 } as const;
  return all
    .filter((i) => liveKeys.has(i.key) || i.status === "saved")
    .sort((a, b) => rank[a.severity] - rank[b.severity] || Number(b.estimatedMonthlyImpact ?? 0) - Number(a.estimatedMonthlyImpact ?? 0));
}
