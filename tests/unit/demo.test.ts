import { describe, expect, it } from "vitest";
import { seedDemo } from "@/lib/server/demo";
import { MemorySystemStore, MemoryUserStore, resetMemoryDb } from "@/lib/server/store/memory";
import { computeBalances } from "@/lib/domain/ledger";
import { computePortfolio } from "@/lib/domain/portfolio";
import { generateInsights } from "@/lib/domain/insights";
import { localDate } from "@/lib/domain/periods";
import { sum } from "@/lib/money";

describe("synthetic demo data", () => {
  it("seeds a balanced ledger through the real services", async () => {
    resetMemoryDb();
    const uid = "00000000-0000-4000-8000-0000000000ff";
    const store = new MemoryUserStore(uid);
    await seedDemo({ userId: uid, email: null, demo: true, store, system: new MemorySystemStore() });
    const [txs, entries, accounts, cats, goals] = await Promise.all([store.listTransactions(), store.listEntries(), store.listAccounts(), store.listCategories(), store.listGoals()]);
    expect(txs.length).toBeGreaterThan(150);
    expect(sum(entries.map((e) => e.amountBase)).isZero()).toBe(true);
    const balances = computeBalances(accounts, entries);
    const checking = accounts.find((a) => a.type === "checking")!;
    expect(balances.get(checking.id)!.cash.gt(0)).toBe(true);
    const p = computePortfolio(txs);
    expect([...p.positions.values()].some((x) => x.symbol === "VOO")).toBe(true);
    const insights = generateInsights({ accounts, transactions: txs, entries, categories: cats, budgets: await store.listBudgets() }, localDate(new Date()), { goals, portfolio: null });
    expect(Array.isArray(insights)).toBe(true);
  });
});
