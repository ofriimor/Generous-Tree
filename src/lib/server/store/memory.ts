import type {
  Account,
  AuditLog,
  Budget,
  Category,
  FinancialPlan,
  FinancialProfile,
  Goal,
  Insight,
  IntegrationEvent,
  IntegrationToken,
  LedgerEntry,
  MerchantRule,
  PricePoint,
  Security,
  Transaction,
} from "@/lib/domain/types";
import { sum } from "@/lib/money";
import type { SystemStore, UserStore } from "./types";

/**
 * In-memory store used by tests and by DEMO_MODE (clearly labeled synthetic
 * data, never persisted). Mirrors the Supabase store's semantics, including
 * the balanced-ledger check that the database enforces with a trigger.
 */
interface UserData {
  profile: FinancialProfile | null;
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
  transactions: Map<string, Transaction>;
  entries: Map<string, LedgerEntry[]>;
  rules: Map<string, MerchantRule>;
  budgets: Map<string, Budget>;
  goals: Map<string, Goal>;
  plan: FinancialPlan | null;
  insights: Map<string, Insight>;
  tokens: Map<string, IntegrationToken>;
  events: IntegrationEvent[];
  audit: AuditLog[];
}

interface MemoryDb {
  users: Map<string, UserData>;
  securities: Map<string, Security>;
  prices: Map<string, (PricePoint & { source: string })[]>;
  fx: Map<string, { rate: string; date: string; source: string }[]>;
}

const g = globalThis as unknown as { __gtMemoryDb?: MemoryDb };
export function memoryDb(): MemoryDb {
  g.__gtMemoryDb ??= { users: new Map(), securities: new Map(), prices: new Map(), fx: new Map() };
  return g.__gtMemoryDb;
}
export function resetMemoryDb() {
  g.__gtMemoryDb = undefined;
}

function userData(userId: string): UserData {
  const db = memoryDb();
  let d = db.users.get(userId);
  if (!d) {
    d = {
      profile: null,
      accounts: new Map(),
      categories: new Map(),
      transactions: new Map(),
      entries: new Map(),
      rules: new Map(),
      budgets: new Map(),
      goals: new Map(),
      plan: null,
      insights: new Map(),
      tokens: new Map(),
      events: [],
      audit: [],
    };
    db.users.set(userId, d);
  }
  return d;
}

const clone = <T>(v: T): T => structuredClone(v);

function assertOwner(userId: string, obj: { userId: string }) {
  if (obj.userId !== userId) throw new Error("forbidden: cross-user write");
}

export class MemoryUserStore implements UserStore {
  constructor(public readonly userId: string) {}
  private get d() {
    return userData(this.userId);
  }

  async getProfile() {
    return this.d.profile ? clone(this.d.profile) : null;
  }
  async saveProfile(p: FinancialProfile) {
    assertOwner(this.userId, p);
    this.d.profile = clone(p);
  }

  async listAccounts() {
    return [...this.d.accounts.values()].map(clone).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async saveAccount(a: Account) {
    assertOwner(this.userId, a);
    this.d.accounts.set(a.id, clone(a));
  }

  async listCategories() {
    return [...this.d.categories.values()].map(clone).sort((a, b) => a.sortOrder - b.sortOrder);
  }
  async saveCategory(c: Category) {
    assertOwner(this.userId, c);
    this.d.categories.set(c.id, clone(c));
  }
  async deleteCategory(id: string) {
    this.d.categories.delete(id);
    for (const c of this.d.categories.values()) if (c.parentId === id) this.d.categories.delete(c.id);
    for (const t of this.d.transactions.values()) {
      if (t.categoryId === id) t.categoryId = null;
      if (t.subcategoryId === id) t.subcategoryId = null;
    }
    for (const list of this.d.entries.values()) for (const e of list) if (e.categoryId === id) e.categoryId = null;
    for (const [bid, b] of this.d.budgets) if (b.categoryId === id) this.d.budgets.delete(bid);
    for (const [rid, r] of this.d.rules) if (r.categoryId === id) this.d.rules.delete(rid);
  }

  async listTransactions() {
    return [...this.d.transactions.values()].map(clone).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }
  async listEntries() {
    return [...this.d.entries.values()].flat().map(clone);
  }
  async getTransaction(id: string) {
    const t = this.d.transactions.get(id);
    return t ? clone(t) : null;
  }
  async findTransactionByExternalId(source: string, externalId: string) {
    const t = [...this.d.transactions.values()].find((x) => x.source === source && x.externalId === externalId);
    return t ? clone(t) : null;
  }
  async saveTransaction(tx: Transaction, entries: LedgerEntry[]) {
    assertOwner(this.userId, tx);
    for (const e of entries) {
      assertOwner(this.userId, e);
      if (e.accountId && !this.d.accounts.has(e.accountId)) throw new Error("forbidden: unknown account");
    }
    if (!sum(entries.map((e) => e.amountBase)).isZero()) throw new Error("ledger not balanced");
    if (tx.externalId) {
      const dup = [...this.d.transactions.values()].find((x) => x.id !== tx.id && x.source === tx.source && x.externalId === tx.externalId);
      if (dup) throw new Error("duplicate external id");
    }
    this.d.transactions.set(tx.id, clone(tx));
    this.d.entries.set(tx.id, entries.map(clone));
  }
  async deleteTransaction(id: string) {
    this.d.transactions.delete(id);
    this.d.entries.delete(id);
  }

  async listMerchantRules() {
    return [...this.d.rules.values()].map(clone);
  }
  async saveMerchantRule(r: MerchantRule) {
    assertOwner(this.userId, r);
    const existing = [...this.d.rules.values()].find((x) => x.pattern === r.pattern && x.origin === r.origin && x.id !== r.id);
    if (existing) this.d.rules.delete(existing.id);
    this.d.rules.set(r.id, clone(r));
  }
  async deleteMerchantRule(id: string) {
    this.d.rules.delete(id);
  }

  async listBudgets() {
    return [...this.d.budgets.values()].map(clone);
  }
  async saveBudget(b: Budget) {
    assertOwner(this.userId, b);
    const existing = [...this.d.budgets.values()].find((x) => x.categoryId === b.categoryId && x.month === b.month && x.id !== b.id);
    if (existing) this.d.budgets.delete(existing.id);
    this.d.budgets.set(b.id, clone(b));
  }
  async deleteBudget(id: string) {
    this.d.budgets.delete(id);
  }

  async listGoals() {
    return [...this.d.goals.values()].map(clone).sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  }
  async saveGoal(goal: Goal) {
    assertOwner(this.userId, goal);
    this.d.goals.set(goal.id, clone(goal));
  }
  async deleteGoal(id: string) {
    this.d.goals.delete(id);
  }

  async getPlan() {
    return this.d.plan ? clone(this.d.plan) : null;
  }
  async savePlan(p: FinancialPlan) {
    assertOwner(this.userId, p);
    this.d.plan = clone(p);
  }

  async listInsights() {
    return [...this.d.insights.values()].map(clone).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async upsertInsights(list: Insight[]) {
    for (const i of list) {
      assertOwner(this.userId, i);
      const existing = [...this.d.insights.values()].find((x) => x.key === i.key);
      if (existing) continue; // keep status chosen by the user
      this.d.insights.set(i.id, clone(i));
    }
  }
  async setInsightStatus(id: string, status: Insight["status"]) {
    const i = this.d.insights.get(id);
    if (i) i.status = status;
  }

  async listTokens() {
    return [...this.d.tokens.values()].map(clone);
  }
  async saveToken(t: IntegrationToken) {
    assertOwner(this.userId, t);
    this.d.tokens.set(t.id, clone(t));
  }
  async listIntegrationEvents(limit: number) {
    return [...this.d.events].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, limit).map(clone);
  }

  async appendAudit(entry: Omit<AuditLog, "id" | "userId" | "createdAt">) {
    this.d.audit.push({ ...clone(entry), id: crypto.randomUUID(), userId: this.userId, createdAt: new Date().toISOString() });
  }
  async listAudit(limit: number) {
    return [...this.d.audit].reverse().slice(0, limit).map(clone);
  }

  async deleteAllData() {
    memoryDb().users.delete(this.userId);
  }
}

export class MemorySystemStore implements SystemStore {
  async listSecurities() {
    return [...memoryDb().securities.values()].map(clone);
  }
  async getSecurityBySymbol(symbol: string) {
    const s = [...memoryDb().securities.values()].find((x) => x.symbol === symbol);
    return s ? clone(s) : null;
  }
  async saveSecurity(s: Security) {
    memoryDb().securities.set(s.id, clone(s));
  }
  async getPriceHistory(symbol: string, from: string) {
    return (memoryDb().prices.get(symbol) ?? []).filter((p) => p.date >= from).map(clone);
  }
  async savePrices(points: (PricePoint & { source: string })[]) {
    const db = memoryDb();
    for (const p of points) {
      const list = db.prices.get(p.symbol) ?? [];
      const i = list.findIndex((x) => x.date === p.date);
      if (i >= 0) list[i] = clone(p);
      else list.push(clone(p));
      list.sort((a, b) => a.date.localeCompare(b.date));
      db.prices.set(p.symbol, list);
    }
  }
  async getFxRate(currency: string, date: string) {
    const list = (memoryDb().fx.get(currency) ?? []).filter((x) => x.date <= date).sort((a, b) => b.date.localeCompare(a.date));
    return list[0] ? { rate: list[0].rate, date: list[0].date } : null;
  }
  async saveFxRate(currency: string, date: string, rate: string, source: string) {
    const db = memoryDb();
    const list = (db.fx.get(currency) ?? []).filter((x) => x.date !== date);
    list.push({ rate, date, source });
    db.fx.set(currency, list);
  }
  async findTokenByHash(hash: string) {
    for (const u of memoryDb().users.values()) for (const t of u.tokens.values()) if (t.tokenHash === hash) return clone(t);
    return null;
  }
  async touchToken(id: string) {
    for (const u of memoryDb().users.values()) {
      const t = u.tokens.get(id);
      if (t) t.lastUsedAt = new Date().toISOString();
    }
  }
  async countRecentEvents(tokenId: string, sinceIso: string) {
    let n = 0;
    for (const u of memoryDb().users.values()) n += u.events.filter((e) => e.tokenId === tokenId && e.receivedAt >= sinceIso).length;
    return n;
  }
  async findAcceptedEvent(userId: string, key: string) {
    const e = userData(userId).events.find((x) => x.idempotencyKey === key && x.status === "accepted");
    return e ? clone(e) : null;
  }
  async logIntegrationEvent(event: IntegrationEvent) {
    userData(event.userId).events.push(clone(event));
  }
  storeForUser(userId: string) {
    return new MemoryUserStore(userId);
  }
}
