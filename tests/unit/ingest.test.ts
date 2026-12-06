import { beforeEach, describe, expect, it } from "vitest";
import { MemorySystemStore, MemoryUserStore, resetMemoryDb } from "@/lib/server/store/memory";
import { completeOnboarding } from "@/lib/server/services/onboarding";
import { createIngestToken, ingest, parseWalletAmount, revokeIngestToken } from "@/lib/server/services/ingest";
import { recordTransaction, updateTransaction } from "@/lib/server/services/transactions";
import type { AppContext } from "@/lib/server/session";
import { DEFAULT_CATEGORIES } from "@/lib/domain/defaults";

const system = new MemorySystemStore();
function ctxFor(userId: string): AppContext {
  return { userId, email: null, demo: true, store: new MemoryUserStore(userId), system };
}

async function onboard(ctx: AppContext) {
  await completeOnboarding(ctx, {
    displayName: "בודק",
    income: { salary: "10000" },
    expenses: { groceries: "1500" },
    categories: DEFAULT_CATEGORIES.map((c) => ({ name: c.name, icon: c.icon, color: c.color, kind: c.kind, isEssential: c.isEssential, subcategories: [] })),
    assets: { checking: "5000" },
    goals: [],
    personality: {},
  });
}

const post = (token: string | null, body: unknown) => ingest(system, token ? `Bearer ${token}` : null, JSON.stringify(body), { demo: true });

describe("Apple Pay ingestion", () => {
  let a: AppContext;
  let b: AppContext;
  let token: string;
  beforeEach(async () => {
    resetMemoryDb();
    a = ctxFor("00000000-0000-4000-8000-00000000000a");
    b = ctxFor("00000000-0000-4000-8000-00000000000b");
    await onboard(a);
    await onboard(b);
    token = (await createIngestToken(a, "iPhone", null)).raw;
  });

  it("parses Wallet amount formats", () => {
    expect(parseWalletAmount("₪45.90")).toEqual({ amount: "45.9", currency: "ILS" });
    expect(parseWalletAmount("$12.00")).toEqual({ amount: "12", currency: "USD" });
    expect(parseWalletAmount("1.234,50 €")).toEqual({ amount: "1234.5", currency: "EUR" });
    expect(parseWalletAmount("abc").amount).toBeNull();
  });

  it("rejects missing, malformed and unknown tokens", async () => {
    expect((await post(null, { amount: "10" })).status).toBe(401);
    expect((await post("gt_live_notarealtokennotarealtoken", { amount: "10" })).status).toBe(401);
    expect((await ingest(system, `Basic ${token}`, "{}", { demo: true })).status).toBe(401);
  });

  it("creates a categorized expense on the card and updates balances", async () => {
    const res = await post(token, { merchant: "Shufersal Deal", amount: "₪123.40", card: "Visa", timestamp: "2026-12-06T10:00:00+02:00" });
    expect(res.status).toBe(201);
    const txs = await a.store.listTransactions();
    const t = txs.find((x) => x.source === "apple_pay_shortcut")!;
    expect(t.amount).toBe("123.40");
    expect(t.paymentMethod).toBe("apple_pay");
    expect(t.status).toBe("posted");
    const cats = await a.store.listCategories();
    expect(cats.find((c) => c.id === t.categoryId)?.name).toBe("סופר וקניות לבית");
    const card = (await a.store.listAccounts()).find((x) => x.type === "credit_card")!;
    expect(t.accountId).toBe(card.id);
  });

  it("is idempotent for duplicate automation events", async () => {
    const body = { merchant: "Wolt", amount: "89.90", timestamp: "2026-12-06T20:00:00+02:00" };
    expect((await post(token, body)).status).toBe(201);
    const second = await post(token, body);
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ status: "duplicate" });
    expect((await a.store.listTransactions()).filter((t) => t.source === "apple_pay_shortcut")).toHaveLength(1);
  });

  it("creates a reviewable draft when fields are missing", async () => {
    const res = await post(token, { merchant: "Somewhere" });
    expect(res.body).toMatchObject({ status: "draft" });
    const t = (await a.store.listTransactions()).find((x) => x.source === "apple_pay_shortcut")!;
    expect(t.status).toBe("draft");
    // Drafts do not touch the ledger.
    expect((await a.store.listEntries()).some((e) => e.transactionId === t.id)).toBe(false);
  });

  it("rejects unexpected fields", async () => {
    expect((await post(token, { amount: "5", user_id: b.userId })).status).toBe(422);
  });

  it("never writes into another user's data", async () => {
    await post(token, { merchant: "Wolt", amount: "50" });
    expect((await b.store.listTransactions()).some((t) => t.source === "apple_pay_shortcut")).toBe(false);
  });

  it("stops accepting a revoked token", async () => {
    const tokens = await a.store.listTokens();
    await revokeIngestToken(a, tokens[0]!.id);
    expect((await post(token, { merchant: "Wolt", amount: "50" })).status).toBe(401);
  });

  it("rate limits per token", async () => {
    for (let i = 0; i < 60; i++) await post(token, { test: true });
    expect((await post(token, { test: true })).status).toBe(429);
  });
});

describe("transaction service", () => {
  it("learns from category corrections", async () => {
    resetMemoryDb();
    const a = ctxFor("00000000-0000-4000-8000-0000000000c1");
    await onboard(a);
    const accounts = await a.store.listAccounts();
    const checking = accounts.find((x) => x.type === "checking")!;
    const cats = await a.store.listCategories();
    const fun = cats.find((c) => c.name === "בילויים")!;
    const t1 = await recordTransaction(a, { kind: "expense", amount: "40", occurredAt: new Date().toISOString(), merchant: "Mystery Place 12", accountId: checking.id });
    expect(t1.categoryId).not.toBe(fun.id);
    await updateTransaction(a, t1.id, { categoryId: fun.id });
    const t2 = await recordTransaction(a, { kind: "expense", amount: "60", occurredAt: new Date().toISOString(), merchant: "MYSTERY PLACE 12", accountId: checking.id });
    expect(t2.categoryId).toBe(fun.id);
    expect(t2.categorizationMethod).toBe("learned");
  });

  it("cannot reference another user's account", async () => {
    resetMemoryDb();
    const a = ctxFor("00000000-0000-4000-8000-0000000000d1");
    const b = ctxFor("00000000-0000-4000-8000-0000000000d2");
    await onboard(a);
    await onboard(b);
    const bAccount = (await b.store.listAccounts())[0]!;
    await expect(recordTransaction(a, { kind: "expense", amount: "10", occurredAt: new Date().toISOString(), accountId: bAccount.id })).rejects.toThrow();
  });

  it("onboarding opening balances are not income", async () => {
    resetMemoryDb();
    const a = ctxFor("00000000-0000-4000-8000-0000000000e1");
    await onboard(a);
    const entries = await a.store.listEntries();
    expect(entries.some((e) => e.nominal === "income")).toBe(false);
    expect(entries.some((e) => e.nominal === "opening_equity")).toBe(true);
  });
});
