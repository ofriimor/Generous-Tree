import { describe, expect, it } from "vitest";
import { buildPostings, computeBalances, LedgerError, reconciliationDelta } from "@/lib/domain/ledger";
import { rebuildLedger } from "@/lib/domain/post";
import { computePortfolio, summarizePortfolio, type Quote } from "@/lib/domain/portfolio";
import { cashflow, netWorth } from "@/lib/domain/reports";
import { D, sum } from "@/lib/money";
import { account, id, tx } from "./helpers";

const NOV = { start: "2026-11-01", end: "2026-11-30" };

function setup() {
  const checking = account("checking");
  const card = account("credit_card", { linkedAccountId: checking.id });
  const broker = account("brokerage", { currency: "USD" });
  const savings = account("savings");
  const accounts = [checking, card, broker, savings];
  const opening = tx({ kind: "balance_adjustment", amount: "20000", accountId: checking.id, source: "onboarding", occurredAt: "2026-11-01T08:00:00Z" });
  return { checking, card, broker, savings, accounts, opening };
}

function totals(accounts: ReturnType<typeof setup>["accounts"], txs: ReturnType<typeof tx>[], quotes = new Map<string, Quote>()) {
  const entries = rebuildLedger(accounts, txs, id);
  const balances = computeBalances(accounts, entries);
  const portfolio = summarizePortfolio(computePortfolio(txs), quotes, new Map([["USD", D("3.7")]]), new Map());
  const nw = netWorth(accounts, balances, portfolio, new Map([["USD", D("3.7")]]));
  const cf = cashflow({ accounts, transactions: txs, entries, categories: [], budgets: [] }, NOV);
  return { entries, balances, nw, cf, portfolio };
}

describe("ledger postings", () => {
  it("every posting is balanced", () => {
    const s = setup();
    const txs = [
      s.opening,
      tx({ kind: "expense", amount: "120.40", accountId: s.checking.id }),
      tx({ kind: "income", amount: "15000", accountId: s.checking.id }),
      tx({ kind: "transfer", amount: "500", accountId: s.checking.id, counterAccountId: s.savings.id }),
    ];
    const { entries } = totals(s.accounts, txs);
    for (const t of txs) {
      const lines = entries.filter((e) => e.transactionId === t.id);
      expect(sum(lines.map((l) => l.amountBase)).isZero()).toBe(true);
    }
  });

  it("rejects negative amounts and same-account transfers", () => {
    const s = setup();
    const ctx = { accounts: new Map(s.accounts.map((a) => [a.id, a])) };
    expect(() => buildPostings(tx({ kind: "expense", amount: "-5", accountId: s.checking.id }), ctx)).toThrow(LedgerError);
    expect(() => buildPostings(tx({ kind: "transfer", amount: "5", accountId: s.checking.id, counterAccountId: s.checking.id }), ctx)).toThrow(LedgerError);
  });

  it("drafts do not affect balances", () => {
    const s = setup();
    const { balances } = totals(s.accounts, [s.opening, tx({ kind: "expense", amount: "999", accountId: s.checking.id, status: "draft" })]);
    expect(balances.get(s.checking.id)!.cash.toString()).toBe("20000");
  });

  it("uses decimal arithmetic (0.1 + 0.2 style sums stay exact)", () => {
    const s = setup();
    const txs = [s.opening, ...Array.from({ length: 10 }, () => tx({ kind: "expense", amount: "0.10", accountId: s.checking.id }))];
    const { balances, cf } = totals(s.accounts, txs);
    expect(balances.get(s.checking.id)!.cash.toFixed(2)).toBe("19999.00");
    expect(cf.expenses.toFixed(2)).toBe("1.00");
  });
});

describe("financial invariants", () => {
  it("buying a stock does not change net worth or consumption", () => {
    const s = setup();
    const buy = tx({
      kind: "investment_buy",
      amount: "2000",
      accountId: s.checking.id,
      counterAccountId: s.broker.id,
      investment: { securityId: "sec_aapl", symbol: "AAPL", quantity: "10", price: "200", fee: "0" },
    });
    const before = totals(s.accounts, [s.opening]);
    const after = totals(s.accounts, [s.opening, buy]);
    expect(after.balances.get(s.checking.id)!.cash.toString()).toBe("18000");
    expect(after.nw.total.toString()).toBe(before.nw.total.toString());
    expect(after.cf.expenses.toString()).toBe("0");
    expect(after.cf.investmentContributions.toString()).toBe("2000");
    expect(after.nw.invested.toString()).toBe("2000");
  });

  it("market movement changes net worth only through valuation", () => {
    const s = setup();
    const buy = tx({
      kind: "investment_buy",
      amount: "100",
      currency: "USD",
      fxRate: "3.7",
      accountId: s.checking.id,
      counterAccountId: s.broker.id,
      investment: { securityId: "sec_v", symbol: "VOO", quantity: "1", price: "100", fee: "0" },
    });
    const quotes = new Map<string, Quote>([["VOO", { symbol: "VOO", price: D(110), previousClose: D(108), currency: "USD", asOf: "", delayed: true, source: "test" }]]);
    const r = totals(s.accounts, [s.opening, buy], quotes);
    expect(r.balances.get(s.checking.id)!.cash.toString()).toBe("19630");
    expect(r.portfolio.unrealizedBase.toString()).toBe("37");
    expect(r.nw.total.toString()).toBe("20037");
  });

  it("credit card settlement does not double-count the expense", () => {
    const s = setup();
    const purchase = tx({ kind: "expense", amount: "300", accountId: s.card.id, occurredAt: "2026-11-05T10:00:00Z" });
    const settle = tx({ kind: "transfer", amount: "300", accountId: s.checking.id, counterAccountId: s.card.id, occurredAt: "2026-11-10T10:00:00Z" });
    const afterPurchase = totals(s.accounts, [s.opening, purchase]);
    expect(afterPurchase.balances.get(s.checking.id)!.cash.toString()).toBe("20000");
    expect(afterPurchase.nw.liabilities.toString()).toBe("300");
    const after = totals(s.accounts, [s.opening, purchase, settle]);
    expect(after.cf.expenses.toString()).toBe("300");
    expect(after.balances.get(s.checking.id)!.cash.toString()).toBe("19700");
    expect(after.nw.liabilities.toString()).toBe("0");
    expect(after.nw.total.toString()).toBe("19700");
  });

  it("existing investment positions do not reduce checking", () => {
    const s = setup();
    const opening = tx({
      kind: "investment_opening",
      amount: "5000",
      counterAccountId: s.broker.id,
      investment: { securityId: "sec_x", symbol: "X", quantity: "50", price: "100", fee: "0" },
    });
    const r = totals(s.accounts, [s.opening, opening]);
    expect(r.balances.get(s.checking.id)!.cash.toString()).toBe("20000");
    expect(r.nw.invested.toString()).toBe("5000");
    expect(r.cf.expenses.toString()).toBe("0");
    expect(r.cf.income.toString()).toBe("0");
  });

  it("transfers between personal accounts are neither income nor spending", () => {
    const s = setup();
    const r = totals(s.accounts, [s.opening, tx({ kind: "transfer", amount: "4000", accountId: s.checking.id, counterAccountId: s.savings.id })]);
    expect(r.cf.income.toString()).toBe("0");
    expect(r.cf.expenses.toString()).toBe("0");
    expect(r.nw.total.toString()).toBe("20000");
    expect(r.nw.savings.toString()).toBe("4000");
  });

  it("refunds reduce category spending", () => {
    const s = setup();
    const r = totals(s.accounts, [
      s.opening,
      tx({ kind: "expense", amount: "250", accountId: s.checking.id, categoryId: "c1" }),
      tx({ kind: "refund", amount: "100", accountId: s.checking.id, categoryId: "c1" }),
    ]);
    expect(r.cf.expenses.toString()).toBe("150");
    expect(r.balances.get(s.checking.id)!.cash.toString()).toBe("19850");
  });

  it("selling realizes gains against average cost", () => {
    const s = setup();
    const inv = (q: string, p: string) => ({ securityId: "sec_a", symbol: "A", quantity: q, price: p, fee: "0" });
    const txs = [
      s.opening,
      tx({ kind: "investment_buy", amount: "1000", accountId: s.checking.id, counterAccountId: s.broker.id, investment: inv("10", "100"), occurredAt: "2026-11-02T10:00:00Z" }),
      tx({ kind: "investment_buy", amount: "2000", accountId: s.checking.id, counterAccountId: s.broker.id, investment: inv("10", "200"), occurredAt: "2026-11-03T10:00:00Z" }),
      tx({ kind: "investment_sell", amount: "2500", accountId: s.checking.id, counterAccountId: s.broker.id, investment: inv("10", "250"), occurredAt: "2026-11-04T10:00:00Z" }),
    ];
    const r = totals(s.accounts, txs);
    const p = computePortfolio(txs);
    const pos = [...p.positions.values()][0]!;
    expect(pos.quantity.toString()).toBe("10");
    expect(pos.costBase.toString()).toBe("1500");
    expect(p.realizedBase.toString()).toBe("1000");
    expect(r.balances.get(s.checking.id)!.cash.toString()).toBe("19500");
    // Realized gain is not ordinary income.
    expect(r.cf.income.toString()).toBe("0");
  });

  it("cannot sell more than held", () => {
    const s = setup();
    const txs = [
      tx({ kind: "investment_sell", amount: "100", counterAccountId: s.broker.id, investment: { securityId: "s", symbol: "S", quantity: "1", price: "100", fee: "0" } }),
    ];
    expect(() => rebuildLedger(s.accounts, txs, id)).toThrow();
  });

  it("stock split keeps cost basis and scales quantity", () => {
    const s = setup();
    const txs = [
      tx({ kind: "investment_buy", amount: "1000", accountId: s.checking.id, counterAccountId: s.broker.id, investment: { securityId: "n", symbol: "N", quantity: "10", price: "100", fee: "0" }, occurredAt: "2026-01-01T00:00:00Z" }),
      tx({ kind: "stock_split", amount: "0", counterAccountId: s.broker.id, investment: { securityId: "n", symbol: "N", quantity: "0", price: "0", fee: "0", splitFrom: "1", splitTo: "4" }, occurredAt: "2026-02-01T00:00:00Z" }),
    ];
    const pos = [...computePortfolio(txs).positions.values()][0]!;
    expect(pos.quantity.toString()).toBe("40");
    expect(pos.costBase.toString()).toBe("1000");
  });

  it("cross-currency transfer preserves base value and native balances", () => {
    const s = setup();
    const r = totals(s.accounts, [
      s.opening,
      tx({ kind: "transfer", amount: "3700", accountId: s.checking.id, counterAccountId: s.broker.id, counterAmount: "1000", counterCurrency: "USD" }),
    ]);
    expect(r.balances.get(s.broker.id)!.cash.toString()).toBe("1000");
    expect(r.balances.get(s.checking.id)!.cash.toString()).toBe("16300");
    expect(r.nw.total.toString()).toBe("20000");
  });

  it("reconciliation delta moves the ledger to the typed balance", () => {
    const s = setup();
    const r = totals(s.accounts, [s.opening, tx({ kind: "expense", amount: "100", accountId: s.checking.id })]);
    const delta = reconciliationDelta(s.checking, r.balances.get(s.checking.id)!, D("19950"));
    expect(delta.toString()).toBe("50");
    const fixed = totals(s.accounts, [s.opening, tx({ kind: "expense", amount: "100", accountId: s.checking.id }), tx({ kind: "balance_adjustment", amount: delta.toString(), accountId: s.checking.id })]);
    expect(fixed.balances.get(s.checking.id)!.cash.toString()).toBe("19950");
    // Adjustments are not spending or income.
    expect(fixed.cf.income.toString()).toBe("0");
    const cardDelta = reconciliationDelta(s.card, fixed.balances.get(s.card.id)!, D("450"));
    expect(cardDelta.toString()).toBe("-450");
  });
});
