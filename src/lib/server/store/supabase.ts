import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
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
import { sum, toMoneyString } from "@/lib/money";
import type { SystemStore, UserStore } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`database error: ${res.error.message}`);
  return res.data;
}

// Numeric columns are cast to text so decimals never pass through a JS float.
const TX_COLS =
  "id,user_id,kind,status,occurred_at,amount::text,currency,fx_rate::text,merchant,notes,category_id,subcategory_id,payment_method,account_id,counter_account_id,counter_amount::text,counter_currency,source,external_id,categorization_confidence,categorization_method,created_at,updated_at,investment_transactions(security_id,symbol,quantity::text,price::text,fee::text,split_from::text,split_to::text)";
const ENTRY_COLS = "id,transaction_id,user_id,account_id,nominal,bucket,amount::text,currency,amount_base::text,category_id,occurred_at";

const txFromRow = (r: Row): Transaction => {
  const inv = Array.isArray(r.investment_transactions) ? r.investment_transactions[0] : r.investment_transactions;
  return {
    id: r.id,
    userId: r.user_id,
    kind: r.kind,
    status: r.status,
    occurredAt: new Date(r.occurred_at).toISOString(),
    amount: r.amount,
    currency: r.currency,
    fxRate: r.fx_rate,
    merchant: r.merchant,
    notes: r.notes,
    categoryId: r.category_id,
    subcategoryId: r.subcategory_id,
    paymentMethod: r.payment_method,
    accountId: r.account_id,
    counterAccountId: r.counter_account_id,
    counterAmount: r.counter_amount,
    counterCurrency: r.counter_currency,
    source: r.source,
    externalId: r.external_id,
    categorizationConfidence: r.categorization_confidence,
    categorizationMethod: r.categorization_method,
    investment: inv
      ? { securityId: inv.security_id, symbol: inv.symbol, quantity: inv.quantity, price: inv.price, fee: inv.fee, splitFrom: inv.split_from, splitTo: inv.split_to }
      : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
};

const entryFromRow = (r: Row): LedgerEntry => ({
  id: r.id,
  transactionId: r.transaction_id,
  userId: r.user_id,
  accountId: r.account_id,
  nominal: r.nominal,
  bucket: r.bucket,
  amount: r.amount,
  currency: r.currency,
  amountBase: r.amount_base,
  categoryId: r.category_id,
  occurredAt: new Date(r.occurred_at).toISOString(),
});

export class SupabaseUserStore implements UserStore {
  constructor(
    private readonly db: SupabaseClient,
    public readonly userId: string,
  ) {}

  async getProfile(): Promise<FinancialProfile | null> {
    const [p, f] = await Promise.all([
      this.db.from("user_profiles").select("*").eq("user_id", this.userId).maybeSingle(),
      this.db.from("financial_preferences").select("*").eq("user_id", this.userId).maybeSingle(),
    ]);
    const r = check(p) as Row | null;
    const pref = check(f) as Row | null;
    if (!r) return null;
    return {
      userId: r.user_id,
      displayName: r.display_name,
      age: r.age,
      employment: r.employment,
      preferredCurrency: r.preferred_currency,
      grammaticalGender: r.grammatical_gender,
      situation: r.situation,
      improvementAreas: r.improvement_areas ?? [],
      income: r.income,
      expenses: r.expenses,
      personality: r.personality,
      onboardingCompletedAt: r.onboarding_completed_at,
      privacyMode: pref?.privacy_mode ?? false,
      aiEnabled: pref?.ai_enabled ?? true,
      insightPreferences: pref?.insight_preferences ?? {},
    };
  }

  async saveProfile(p: FinancialProfile) {
    check(
      await this.db.from("user_profiles").upsert({
        user_id: this.userId,
        display_name: p.displayName,
        age: p.age,
        employment: p.employment,
        preferred_currency: p.preferredCurrency,
        grammatical_gender: p.grammaticalGender,
        situation: p.situation,
        improvement_areas: p.improvementAreas,
        income: p.income,
        expenses: p.expenses,
        personality: p.personality,
        onboarding_completed_at: p.onboardingCompletedAt,
        updated_at: new Date().toISOString(),
      }),
    );
    check(
      await this.db.from("financial_preferences").upsert({
        user_id: this.userId,
        privacy_mode: p.privacyMode,
        ai_enabled: p.aiEnabled,
        insight_preferences: p.insightPreferences,
        updated_at: new Date().toISOString(),
      }),
    );
  }

  async listAccounts(): Promise<Account[]> {
    const rows = check(await this.db.from("accounts").select("*").eq("user_id", this.userId).order("created_at")) as Row[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      type: r.type,
      currency: r.currency,
      isArchived: r.is_archived,
      settlementDay: r.settlement_day,
      linkedAccountId: r.linked_account_id,
      createdAt: r.created_at,
    }));
  }
  async saveAccount(a: Account) {
    check(
      await this.db.from("accounts").upsert({
        id: a.id,
        user_id: this.userId,
        name: a.name,
        type: a.type,
        currency: a.currency,
        is_archived: a.isArchived,
        settlement_day: a.settlementDay ?? null,
        linked_account_id: a.linkedAccountId ?? null,
        created_at: a.createdAt,
      }),
    );
  }

  async listCategories(): Promise<Category[]> {
    const rows = check(await this.db.from("categories").select("*").eq("user_id", this.userId).order("sort_order")) as Row[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      icon: r.icon,
      color: r.color,
      kind: r.kind,
      isEssential: r.is_essential,
      parentId: r.parent_id,
      sortOrder: r.sort_order,
      isArchived: r.is_archived,
    }));
  }
  async saveCategory(c: Category) {
    check(
      await this.db.from("categories").upsert({
        id: c.id,
        user_id: this.userId,
        name: c.name,
        icon: c.icon,
        color: c.color,
        kind: c.kind,
        is_essential: c.isEssential,
        parent_id: c.parentId,
        sort_order: c.sortOrder,
        is_archived: c.isArchived,
      }),
    );
  }
  async deleteCategory(id: string) {
    check(await this.db.from("categories").delete().eq("id", id).eq("user_id", this.userId));
  }

  async listTransactions(): Promise<Transaction[]> {
    const out: Transaction[] = [];
    // Page through results; PostgREST caps responses at 1000 rows by default.
    for (let from = 0; ; from += 1000) {
      const rows = check(
        await this.db.from("transactions").select(TX_COLS).eq("user_id", this.userId).order("occurred_at", { ascending: false }).range(from, from + 999),
      ) as Row[];
      out.push(...rows.map(txFromRow));
      if (rows.length < 1000) break;
    }
    return out;
  }
  async listEntries(): Promise<LedgerEntry[]> {
    const out: LedgerEntry[] = [];
    for (let from = 0; ; from += 1000) {
      const rows = check(await this.db.from("ledger_entries").select(ENTRY_COLS).eq("user_id", this.userId).order("occurred_at").range(from, from + 999)) as Row[];
      out.push(...rows.map(entryFromRow));
      if (rows.length < 1000) break;
    }
    return out;
  }
  async getTransaction(id: string) {
    const r = check(await this.db.from("transactions").select(TX_COLS).eq("id", id).eq("user_id", this.userId).maybeSingle()) as Row | null;
    return r ? txFromRow(r) : null;
  }
  async findTransactionByExternalId(source: string, externalId: string) {
    const r = check(
      await this.db.from("transactions").select(TX_COLS).eq("user_id", this.userId).eq("source", source).eq("external_id", externalId).maybeSingle(),
    ) as Row | null;
    return r ? txFromRow(r) : null;
  }
  async saveTransaction(tx: Transaction, entries: LedgerEntry[]) {
    const p_tx = {
      id: tx.id,
      user_id: this.userId,
      kind: tx.kind,
      status: tx.status,
      occurred_at: tx.occurredAt,
      amount: tx.amount,
      currency: tx.currency,
      fx_rate: tx.fxRate,
      merchant: tx.merchant,
      notes: tx.notes,
      category_id: tx.categoryId,
      subcategory_id: tx.subcategoryId,
      payment_method: tx.paymentMethod,
      account_id: tx.accountId,
      counter_account_id: tx.counterAccountId,
      counter_amount: tx.counterAmount,
      counter_currency: tx.counterCurrency,
      source: tx.source,
      external_id: tx.externalId,
      categorization_confidence: tx.categorizationConfidence,
      categorization_method: tx.categorizationMethod,
      created_at: tx.createdAt,
      updated_at: tx.updatedAt,
    };
    const p_entries = entries.map((e) => ({
      account_id: e.accountId,
      nominal: e.nominal,
      bucket: e.bucket,
      amount: e.amount,
      currency: e.currency,
      amount_base: toMoneyString(e.amountBase),
      category_id: e.categoryId,
    }));
    const p_investment = tx.investment
      ? {
          security_id: tx.investment.securityId,
          symbol: tx.investment.symbol,
          quantity: tx.investment.quantity,
          price: tx.investment.price,
          fee: tx.investment.fee,
          split_from: tx.investment.splitFrom ?? null,
          split_to: tx.investment.splitTo ?? null,
        }
      : null;
    check(await this.db.rpc("save_transaction", { p_user: this.userId, p_tx, p_entries, p_investment }));
  }
  async deleteTransaction(id: string) {
    check(await this.db.from("transactions").delete().eq("id", id).eq("user_id", this.userId));
  }

  async listMerchantRules(): Promise<MerchantRule[]> {
    const rows = check(await this.db.from("merchant_rules").select("*").eq("user_id", this.userId)) as Row[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      pattern: r.pattern,
      matchType: r.match_type,
      categoryId: r.category_id,
      subcategoryId: r.subcategory_id,
      origin: r.origin,
      hits: r.hits,
      updatedAt: r.updated_at,
    }));
  }
  async saveMerchantRule(r: MerchantRule) {
    check(
      await this.db.from("merchant_rules").upsert(
        {
          user_id: this.userId,
          pattern: r.pattern,
          match_type: r.matchType,
          category_id: r.categoryId,
          subcategory_id: r.subcategoryId,
          origin: r.origin,
          hits: r.hits,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,pattern,origin" },
      ),
    );
  }
  async deleteMerchantRule(id: string) {
    check(await this.db.from("merchant_rules").delete().eq("id", id).eq("user_id", this.userId));
  }

  async listBudgets(): Promise<Budget[]> {
    const rows = check(await this.db.from("budgets").select("id,user_id,category_id,amount::text,month").eq("user_id", this.userId)) as Row[];
    return rows.map((r) => ({ id: r.id, userId: r.user_id, categoryId: r.category_id, amount: r.amount, month: r.month }));
  }
  async saveBudget(b: Budget) {
    check(
      await this.db
        .from("budgets")
        .upsert({ user_id: this.userId, category_id: b.categoryId, amount: b.amount, month: b.month }, { onConflict: "user_id,category_id,month" }),
    );
  }
  async deleteBudget(id: string) {
    check(await this.db.from("budgets").delete().eq("id", id).eq("user_id", this.userId));
  }

  async listGoals(): Promise<Goal[]> {
    const rows = check(
      await this.db
        .from("financial_goals")
        .select("*,target_amount::text,monthly_contribution::text,goal_allocations(account_id,amount::text)")
        .eq("user_id", this.userId)
        .order("target_date"),
    ) as Row[];
    return rows.map((r) => {
      const allocs = (r.goal_allocations ?? []) as Row[];
      return {
        id: r.id,
        userId: r.user_id,
        name: r.name,
        icon: r.icon,
        targetAmount: r.target_amount,
        targetDate: r.target_date,
        horizon: r.horizon,
        priority: r.priority,
        monthlyContribution: r.monthly_contribution,
        allocatedAmount: toMoneyString(sum(allocs.map((a) => a.amount as string))),
        linkedAccountIds: [...new Set(allocs.map((a) => a.account_id).filter(Boolean))],
        inflationAdjusted: r.inflation_adjusted,
        status: r.status,
        createdAt: r.created_at,
      };
    });
  }
  async saveGoal(goal: Goal) {
    check(
      await this.db.from("financial_goals").upsert({
        id: goal.id,
        user_id: this.userId,
        name: goal.name,
        icon: goal.icon,
        target_amount: goal.targetAmount,
        target_date: goal.targetDate,
        horizon: goal.horizon,
        priority: goal.priority,
        monthly_contribution: goal.monthlyContribution,
        inflation_adjusted: goal.inflationAdjusted,
        status: goal.status,
        created_at: goal.createdAt,
      }),
    );
    // Replace allocations: one row holding the amount, plus link-only rows.
    check(await this.db.from("goal_allocations").delete().eq("goal_id", goal.id).eq("user_id", this.userId));
    const ids = goal.linkedAccountIds.length ? goal.linkedAccountIds : [null];
    const rows = ids.map((accountId, i) => ({ user_id: this.userId, goal_id: goal.id, account_id: accountId, amount: i === 0 ? goal.allocatedAmount : "0" }));
    check(await this.db.from("goal_allocations").insert(rows));
  }
  async deleteGoal(id: string) {
    check(await this.db.from("financial_goals").delete().eq("id", id).eq("user_id", this.userId));
  }

  async getPlan(): Promise<FinancialPlan | null> {
    const r = check(await this.db.from("financial_plans").select("*").eq("user_id", this.userId).maybeSingle()) as Row | null;
    return r ? { userId: r.user_id, generatedAt: r.generated_at, data: r.data } : null;
  }
  async savePlan(p: FinancialPlan) {
    check(await this.db.from("financial_plans").upsert({ user_id: this.userId, generated_at: p.generatedAt, data: p.data }));
  }

  async listInsights(): Promise<Insight[]> {
    const rows = check(
      await this.db.from("financial_insights").select("*,estimated_monthly_impact::text").eq("user_id", this.userId).order("created_at", { ascending: false }).limit(200),
    ) as Row[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      key: r.key,
      type: r.type,
      severity: r.severity,
      title: r.title,
      detected: r.detected,
      whyItMatters: r.why_it_matters,
      action: r.action,
      estimatedMonthlyImpact: r.estimated_monthly_impact,
      goalId: r.goal_id,
      status: r.status,
      createdAt: r.created_at,
    }));
  }
  async upsertInsights(list: Insight[]) {
    if (!list.length) return;
    check(
      await this.db.from("financial_insights").upsert(
        list.map((i) => ({
          user_id: this.userId,
          key: i.key,
          type: i.type,
          severity: i.severity,
          title: i.title,
          detected: i.detected,
          why_it_matters: i.whyItMatters,
          action: i.action,
          estimated_monthly_impact: i.estimatedMonthlyImpact,
          goal_id: i.goalId,
        })),
        { onConflict: "user_id,key", ignoreDuplicates: true },
      ),
    );
  }
  async setInsightStatus(id: string, status: Insight["status"]) {
    check(await this.db.from("financial_insights").update({ status }).eq("id", id).eq("user_id", this.userId));
  }

  async listTokens(): Promise<IntegrationToken[]> {
    const rows = check(await this.db.from("integration_tokens").select("*").eq("user_id", this.userId).order("created_at", { ascending: false })) as Row[];
    return rows.map(tokenFromRow);
  }
  async saveToken(t: IntegrationToken) {
    check(
      await this.db.from("integration_tokens").upsert({
        id: t.id,
        user_id: this.userId,
        name: t.name,
        token_hash: t.tokenHash,
        prefix: t.prefix,
        default_account_id: t.defaultAccountId,
        created_at: t.createdAt,
        revoked_at: t.revokedAt,
        last_used_at: t.lastUsedAt,
      }),
    );
  }
  async listIntegrationEvents(limit: number): Promise<IntegrationEvent[]> {
    const rows = check(await this.db.from("integration_events").select("*").eq("user_id", this.userId).order("received_at", { ascending: false }).limit(limit)) as Row[];
    return rows.map(eventFromRow);
  }

  async appendAudit(entry: Omit<AuditLog, "id" | "userId" | "createdAt">) {
    check(await this.db.from("audit_logs").insert({ user_id: this.userId, action: entry.action, entity: entry.entity, entity_id: entry.entityId, meta: entry.meta }));
  }
  async listAudit(limit: number): Promise<AuditLog[]> {
    const rows = check(await this.db.from("audit_logs").select("*").eq("user_id", this.userId).order("created_at", { ascending: false }).limit(limit)) as Row[];
    return rows.map((r) => ({ id: String(r.id), userId: r.user_id, action: r.action, entity: r.entity, entityId: r.entity_id, meta: r.meta, createdAt: r.created_at }));
  }

  async deleteAllData() {
    check(await this.db.rpc("delete_my_financial_data"));
  }
}

const tokenFromRow = (r: Row): IntegrationToken => ({
  id: r.id,
  userId: r.user_id,
  name: r.name,
  tokenHash: r.token_hash,
  prefix: r.prefix,
  defaultAccountId: r.default_account_id,
  createdAt: r.created_at,
  revokedAt: r.revoked_at,
  lastUsedAt: r.last_used_at,
});

const eventFromRow = (r: Row): IntegrationEvent => ({
  id: r.id,
  userId: r.user_id,
  tokenId: r.token_id,
  idempotencyKey: r.idempotency_key,
  status: r.status,
  transactionId: r.transaction_id,
  message: r.message,
  receivedAt: r.received_at,
});

/** Reference data + ingestion helpers. `db` must be the service-role client for writes. */
export class SupabaseSystemStore implements SystemStore {
  constructor(private readonly db: SupabaseClient) {}

  async listSecurities(): Promise<Security[]> {
    return (check(await this.db.from("securities").select("*")) as Row[]).map(secFromRow);
  }
  async getSecurityBySymbol(symbol: string) {
    const r = check(await this.db.from("securities").select("*").eq("symbol", symbol).maybeSingle()) as Row | null;
    return r ? secFromRow(r) : null;
  }
  async saveSecurity(s: Security) {
    check(
      await this.db
        .from("securities")
        .upsert({ id: s.id, symbol: s.symbol, name: s.name, type: s.type, currency: s.currency, exchange: s.exchange, sector: s.sector, country: s.country }, { onConflict: "symbol", ignoreDuplicates: true }),
    );
  }
  async getPriceHistory(symbol: string, from: string): Promise<PricePoint[]> {
    const rows = check(await this.db.from("market_prices").select("symbol,date,close::text").eq("symbol", symbol).gte("date", from).order("date").limit(5000)) as Row[];
    return rows.map((r) => ({ symbol: r.symbol, date: r.date, close: r.close }));
  }
  async savePrices(points: (PricePoint & { source: string })[]) {
    if (!points.length) return;
    check(await this.db.from("market_prices").upsert(points.map((p) => ({ symbol: p.symbol, date: p.date.slice(0, 10), close: p.close, source: p.source, fetched_at: new Date().toISOString() }))));
  }
  async getFxRate(currency: string, date: string) {
    const r = check(
      await this.db.from("exchange_rates").select("date,rate_to_ils::text").eq("currency", currency).lte("date", date).order("date", { ascending: false }).limit(1).maybeSingle(),
    ) as Row | null;
    return r ? { rate: r.rate_to_ils, date: r.date } : null;
  }
  async saveFxRate(currency: string, date: string, rate: string, source: string) {
    check(await this.db.from("exchange_rates").upsert({ currency, date, rate_to_ils: rate, source, fetched_at: new Date().toISOString() }));
  }
  async findTokenByHash(hash: string) {
    const r = check(await this.db.from("integration_tokens").select("*").eq("token_hash", hash).maybeSingle()) as Row | null;
    return r ? tokenFromRow(r) : null;
  }
  async touchToken(id: string) {
    check(await this.db.from("integration_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", id));
  }
  async countRecentEvents(tokenId: string, sinceIso: string) {
    const res = await this.db.from("integration_events").select("id", { count: "exact", head: true }).eq("token_id", tokenId).gte("received_at", sinceIso);
    if (res.error) throw new Error(res.error.message);
    return res.count ?? 0;
  }
  async findAcceptedEvent(userId: string, key: string) {
    const r = check(
      await this.db.from("integration_events").select("*").eq("user_id", userId).eq("idempotency_key", key).eq("status", "accepted").maybeSingle(),
    ) as Row | null;
    return r ? eventFromRow(r) : null;
  }
  async logIntegrationEvent(e: IntegrationEvent) {
    check(
      await this.db.from("integration_events").insert({
        id: e.id,
        user_id: e.userId,
        token_id: e.tokenId,
        idempotency_key: e.idempotencyKey,
        status: e.status,
        transaction_id: e.transactionId,
        message: e.message,
        received_at: e.receivedAt,
      }),
    );
  }
  storeForUser(userId: string): UserStore {
    return new SupabaseUserStore(this.db, userId);
  }
}

const secFromRow = (r: Row): Security => ({
  id: r.id,
  symbol: r.symbol,
  name: r.name,
  type: r.type,
  currency: r.currency,
  exchange: r.exchange,
  sector: r.sector,
  country: r.country,
});
