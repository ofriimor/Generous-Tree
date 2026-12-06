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

/**
 * Persistence boundary. Every method is scoped to one user; the Supabase
 * implementation additionally relies on row-level security, so even a bug
 * here cannot read another user's rows.
 */
export interface UserStore {
  readonly userId: string;

  getProfile(): Promise<FinancialProfile | null>;
  saveProfile(profile: FinancialProfile): Promise<void>;

  listAccounts(): Promise<Account[]>;
  saveAccount(account: Account): Promise<void>;

  listCategories(): Promise<Category[]>;
  saveCategory(category: Category): Promise<void>;
  deleteCategory(id: string): Promise<void>;

  listTransactions(): Promise<Transaction[]>;
  listEntries(): Promise<LedgerEntry[]>;
  getTransaction(id: string): Promise<Transaction | null>;
  findTransactionByExternalId(source: string, externalId: string): Promise<Transaction | null>;
  /** Atomically writes the header, its ledger lines and investment details. */
  saveTransaction(tx: Transaction, entries: LedgerEntry[]): Promise<void>;
  deleteTransaction(id: string): Promise<void>;

  listMerchantRules(): Promise<MerchantRule[]>;
  saveMerchantRule(rule: MerchantRule): Promise<void>;
  deleteMerchantRule(id: string): Promise<void>;

  listBudgets(): Promise<Budget[]>;
  saveBudget(budget: Budget): Promise<void>;
  deleteBudget(id: string): Promise<void>;

  listGoals(): Promise<Goal[]>;
  saveGoal(goal: Goal): Promise<void>;
  deleteGoal(id: string): Promise<void>;

  getPlan(): Promise<FinancialPlan | null>;
  savePlan(plan: FinancialPlan): Promise<void>;

  listInsights(): Promise<Insight[]>;
  upsertInsights(insights: Insight[]): Promise<void>;
  setInsightStatus(id: string, status: Insight["status"]): Promise<void>;

  listTokens(): Promise<IntegrationToken[]>;
  saveToken(token: IntegrationToken): Promise<void>;
  listIntegrationEvents(limit: number): Promise<IntegrationEvent[]>;

  appendAudit(entry: Omit<AuditLog, "id" | "userId" | "createdAt">): Promise<void>;
  listAudit(limit: number): Promise<AuditLog[]>;

  deleteAllData(): Promise<void>;
}

/** Shared reference data and server-only operations. */
export interface SystemStore {
  listSecurities(): Promise<Security[]>;
  getSecurityBySymbol(symbol: string): Promise<Security | null>;
  saveSecurity(security: Security): Promise<void>;
  getPriceHistory(symbol: string, from: string): Promise<PricePoint[]>;
  savePrices(points: (PricePoint & { source: string })[]): Promise<void>;
  getFxRate(currency: string, date: string): Promise<{ rate: string; date: string } | null>;
  saveFxRate(currency: string, date: string, rate: string, source: string): Promise<void>;

  // Ingestion (no user session): token lookup and logging.
  findTokenByHash(hash: string): Promise<IntegrationToken | null>;
  touchToken(id: string): Promise<void>;
  countRecentEvents(tokenId: string, sinceIso: string): Promise<number>;
  findAcceptedEvent(userId: string, idempotencyKey: string): Promise<IntegrationEvent | null>;
  logIntegrationEvent(event: IntegrationEvent): Promise<void>;
  /** A store acting for the token owner (service role; used only after token validation). */
  storeForUser(userId: string): UserStore;
}
