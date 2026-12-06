import type { DecimalString } from "@/lib/money";

export const BASE_CURRENCY = "ILS";
export const SUPPORTED_CURRENCIES = ["ILS", "USD", "EUR", "GBP"] as const;
export type CurrencyCode = string;

export type AccountType =
  | "checking"
  | "savings"
  | "cash"
  | "credit_card"
  | "brokerage"
  | "pension"
  | "education_fund"
  | "loan"
  | "other_asset"
  | "other_liability";

/** Liquid money, invested assets, restricted (pension / study fund) and debt. */
export type AccountClass = "liquid" | "invested" | "restricted" | "debt";

export interface Account {
  id: string;
  userId: string;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  isArchived: boolean;
  /** Day of month a credit card is settled from its linked account (informational). */
  settlementDay?: number | null;
  linkedAccountId?: string | null;
  createdAt: string;
}

export type TxKind =
  | "expense"
  | "income"
  | "transfer"
  | "refund"
  | "balance_adjustment"
  | "investment_buy"
  | "investment_sell"
  | "dividend"
  | "investment_fee"
  | "investment_opening"
  | "stock_split";

export type PaymentMethod =
  | "debit_card"
  | "credit_card"
  | "apple_pay"
  | "bit"
  | "cash"
  | "bank_transfer"
  | "standing_order"
  | "other";

export type TxSource = "manual" | "apple_pay_shortcut" | "csv_import" | "onboarding" | "assistant" | "system";
export type TxStatus = "posted" | "draft";
export type CategorizationMethod = "user_rule" | "learned" | "keyword" | "history" | "ai" | "manual" | "none";

export interface InvestmentDetails {
  securityId: string;
  symbol: string;
  /** Quantity of shares/units (positive). For splits: the ratio numerator/denominator below. */
  quantity: DecimalString;
  /** Price per unit in transaction currency. */
  price: DecimalString;
  fee: DecimalString;
  splitFrom?: DecimalString | null;
  splitTo?: DecimalString | null;
}

export interface Transaction {
  id: string;
  userId: string;
  kind: TxKind;
  status: TxStatus;
  occurredAt: string; // ISO timestamp
  /** Positive amount in `currency`. For investment buys this is the total cash moved (qty*price+fee). */
  amount: DecimalString;
  currency: CurrencyCode;
  /** Units of BASE_CURRENCY per one unit of `currency` at transaction time. Preserved historically. */
  fxRate: DecimalString;
  merchant: string | null;
  notes: string | null;
  categoryId: string | null;
  subcategoryId: string | null;
  paymentMethod: PaymentMethod | null;
  /** Source account (money leaves) or destination for income. */
  accountId: string | null;
  /** Destination account for transfers / brokerage for investments. */
  counterAccountId: string | null;
  /** For cross-currency transfers: amount received in the destination account's currency. */
  counterAmount: DecimalString | null;
  counterCurrency: CurrencyCode | null;
  source: TxSource;
  externalId: string | null;
  categorizationConfidence: number | null;
  categorizationMethod: CategorizationMethod | null;
  investment: InvestmentDetails | null;
  createdAt: string;
  updatedAt: string;
}

/** Nominal (non-balance-sheet) sides of a posting. */
export type Nominal =
  | "expense"
  | "income"
  | "opening_equity"
  | "balance_adjustment"
  | "realized_gain"
  | "dividend_income"
  | "investment_fee";

export type Bucket = "cash" | "holdings";

export interface LedgerEntry {
  id: string;
  transactionId: string;
  userId: string;
  accountId: string | null;
  nominal: Nominal | null;
  bucket: Bucket;
  /** Debit positive, credit negative, in `currency`. */
  amount: DecimalString;
  currency: CurrencyCode;
  /** Same entry in BASE_CURRENCY. Sum over a transaction must be exactly 0. */
  amountBase: DecimalString;
  categoryId: string | null;
  occurredAt: string;
}

export interface Category {
  id: string;
  userId: string;
  name: string;
  icon: string;
  color: string;
  kind: "expense" | "income";
  isEssential: boolean;
  parentId: string | null;
  sortOrder: number;
  isArchived: boolean;
}

export interface MerchantRule {
  id: string;
  userId: string;
  /** Normalized merchant key. */
  pattern: string;
  matchType: "exact" | "contains";
  categoryId: string;
  subcategoryId: string | null;
  /** "user" rules are explicit; "learned" come from corrections. */
  origin: "user" | "learned";
  hits: number;
  updatedAt: string;
}

export interface Budget {
  id: string;
  userId: string;
  categoryId: string;
  amount: DecimalString;
  /** First day of the month the budget starts applying; null = every month. */
  month: string | null;
}

export type GoalPriority = "high" | "medium" | "low";
export type GoalHorizon = "6m" | "1y" | "3y" | "5y" | "10y" | "custom";

export interface Goal {
  id: string;
  userId: string;
  name: string;
  icon: string;
  targetAmount: DecimalString;
  targetDate: string; // yyyy-mm-dd
  horizon: GoalHorizon;
  priority: GoalPriority;
  monthlyContribution: DecimalString;
  /** Savings explicitly earmarked for this goal (goal_allocations). */
  allocatedAmount: DecimalString;
  linkedAccountIds: string[];
  inflationAdjusted: boolean;
  status: "active" | "achieved" | "paused";
  createdAt: string;
}

export interface Security {
  id: string;
  symbol: string;
  name: string;
  type: "stock" | "etf" | "fund" | "bond" | "crypto" | "other";
  currency: CurrencyCode;
  exchange: string | null;
  sector: string | null;
  country: string | null;
}

export interface PricePoint {
  symbol: string;
  date: string; // yyyy-mm-dd or ISO
  close: DecimalString;
}

export type EmploymentStatus = "employee" | "self_employed" | "both" | "student" | "soldier" | "unemployed" | "retired" | "other";

export interface FinancialProfile {
  userId: string;
  displayName: string;
  age: number | null;
  employment: EmploymentStatus | null;
  preferredCurrency: CurrencyCode;
  grammaticalGender: "f" | "m" | "neutral";
  situation: string | null;
  improvementAreas: string[];
  income: {
    salary: DecimalString | null;
    additional: DecimalString | null;
    freelance: DecimalString | null;
    support: DecimalString | null;
    irregular: DecimalString | null;
    isVariable: boolean;
    expectedChange: "up" | "down" | "same" | null;
  };
  expenses: Record<string, DecimalString | null>;
  personality: {
    riskTolerance: number | null; // 1..5
    knowledge: number | null; // 1..5
    spendingStyle: "saver" | "balanced" | "spender" | null;
    stress: number | null; // 1..5
    savingDiscipline: number | null; // 1..5
    investmentExperience: "none" | "some" | "experienced" | null;
    enjoyVsSave: number | null; // 0 (enjoy now) .. 100 (save)
  };
  onboardingCompletedAt: string | null;
  privacyMode: boolean;
  aiEnabled: boolean;
  insightPreferences: Record<string, boolean>;
}

export interface FinancialPlan {
  userId: string;
  generatedAt: string;
  data: import("./plan").PlanResult;
}

export type InsightStatus = "new" | "saved" | "dismissed" | "completed";

export interface Insight {
  id: string;
  userId: string;
  /** Stable key used for de-duplication, e.g. "budget_overrun:cat123:2026-12". */
  key: string;
  type: string;
  severity: "info" | "positive" | "attention";
  title: string;
  detected: string;
  whyItMatters: string;
  action: string;
  estimatedMonthlyImpact: DecimalString | null;
  goalId: string | null;
  status: InsightStatus;
  createdAt: string;
}

export interface IntegrationToken {
  id: string;
  userId: string;
  name: string;
  /** SHA-256 hash of the token; the raw token is shown once. */
  tokenHash: string;
  prefix: string;
  defaultAccountId: string | null;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface IntegrationEvent {
  id: string;
  userId: string;
  tokenId: string;
  idempotencyKey: string;
  status: "accepted" | "duplicate" | "rejected";
  transactionId: string | null;
  message: string | null;
  receivedAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  action: string;
  entity: string;
  entityId: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
}
