/** Serializable view models passed from server components to client components. */

export interface TxView {
  id: string;
  kind: string;
  status: "posted" | "draft";
  occurredAt: string;
  merchant: string | null;
  amount: string;
  currency: string;
  amountBase: string;
  /** +1 money in, -1 money out, 0 neutral (transfers / adjustments) — for display sign only. */
  direction: 1 | -1 | 0;
  categoryId: string | null;
  subcategoryId: string | null;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  paymentMethod: string | null;
  accountId: string | null;
  accountName: string | null;
  counterAccountName: string | null;
  source: string;
  confidence: number | null;
  method: string | null;
  notes: string | null;
  symbol: string | null;
}

export interface InsightView {
  id: string;
  type: string;
  severity: "info" | "positive" | "attention";
  title: string;
  detected: string;
  whyItMatters: string;
  action: string;
  estimatedMonthlyImpact: string | null;
  goalName: string | null;
  status: "new" | "saved" | "dismissed" | "completed";
}

export interface CategoryView {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: "expense" | "income";
  parentId: string | null;
  isEssential: boolean;
}
