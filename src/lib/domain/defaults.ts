import type { AccountType, Category } from "./types";

export interface CategoryTemplate {
  key: string;
  name: string;
  icon: string;
  color: string;
  kind: "expense" | "income";
  isEssential: boolean;
  /** Matching onboarding expense field, used to turn answers into budgets. */
  expenseField?: string;
}

export const DEFAULT_CATEGORIES: CategoryTemplate[] = [
  { key: "food", name: "אוכל ומסעדות", icon: "utensils", color: "#F47230", kind: "expense", isEssential: false, expenseField: "restaurants" },
  { key: "groceries", name: "סופר וקניות לבית", icon: "shopping-cart", color: "#3D7F3C", kind: "expense", isEssential: true, expenseField: "groceries" },
  { key: "clothing", name: "בגדים ואופנה", icon: "shirt", color: "#EE7FAC", kind: "expense", isEssential: false, expenseField: "shopping" },
  { key: "transport", name: "תחבורה", icon: "bus", color: "#257DE0", kind: "expense", isEssential: true, expenseField: "transport" },
  { key: "car", name: "רכב ודלק", icon: "car", color: "#6A4CE2", kind: "expense", isEssential: true },
  { key: "fun", name: "בילויים", icon: "party-popper", color: "#F2A600", kind: "expense", isEssential: false, expenseField: "entertainment" },
  { key: "travel", name: "טיולים וחופשות", icon: "plane", color: "#00B894", kind: "expense", isEssential: false, expenseField: "travel" },
  { key: "health", name: "בריאות", icon: "heart-pulse", color: "#EC4647", kind: "expense", isEssential: true, expenseField: "health" },
  { key: "education", name: "לימודים", icon: "graduation-cap", color: "#8B7FB5", kind: "expense", isEssential: true, expenseField: "education" },
  { key: "grooming", name: "טיפוח", icon: "sparkles", color: "#E3A6A0", kind: "expense", isEssential: false },
  { key: "subscriptions", name: "מנויים", icon: "repeat", color: "#7C9A6E", kind: "expense", isEssential: false, expenseField: "subscriptions" },
  { key: "gifts", name: "מתנות", icon: "gift", color: "#D4A373", kind: "expense", isEssential: false },
  { key: "housing", name: "מגורים", icon: "home", color: "#5C6B5A", kind: "expense", isEssential: true, expenseField: "housing" },
  { key: "bills", name: "חשבונות", icon: "receipt", color: "#A3A380", kind: "expense", isEssential: true, expenseField: "utilities" },
  { key: "pets", name: "חיות מחמד", icon: "paw-print", color: "#B08968", kind: "expense", isEssential: false },
  { key: "debt", name: "החזרי הלוואות", icon: "landmark", color: "#8A6F68", kind: "expense", isEssential: true, expenseField: "debt" },
  { key: "other", name: "אחר", icon: "circle-ellipsis", color: "#B8B8AE", kind: "expense", isEssential: false, expenseField: "other" },
  { key: "salary", name: "משכורת", icon: "briefcase", color: "#437742", kind: "income", isEssential: false },
  { key: "freelance", name: "עבודה עצמאית", icon: "laptop", color: "#5FA8A0", kind: "income", isEssential: false },
  { key: "other_income", name: "הכנסה אחרת", icon: "coins", color: "#97ACC8", kind: "income", isEssential: false },
];

/** First 8 = validated categorical chart palette (CVD-safe in this order); the rest are muted extras. */
export const CATEGORY_COLORS = [
  "#3D7F3C", "#257DE0", "#F47230", "#00B894", "#F2A600", "#EE7FAC", "#6A4CE2", "#EC4647",
  "#8B7FB5", "#E3A6A0", "#7C9A6E", "#D4A373", "#5C6B5A", "#A3A380", "#B08968", "#B8B8AE",
];

export const CATEGORY_ICONS = [
  "utensils", "shopping-cart", "shirt", "bus", "car", "party-popper", "plane", "heart-pulse", "graduation-cap",
  "sparkles", "repeat", "gift", "home", "receipt", "paw-print", "landmark", "circle-ellipsis", "briefcase",
  "laptop", "coins", "coffee", "baby", "dumbbell", "book-open", "smartphone", "wrench", "music", "palette",
];

export function categoriesFromTemplates(userId: string, templates: CategoryTemplate[], newId: () => string): Category[] {
  return templates.map((t, i) => ({
    id: newId(),
    userId,
    name: t.name,
    icon: t.icon,
    color: t.color,
    kind: t.kind,
    isEssential: t.isEssential,
    parentId: null,
    sortOrder: i,
    isArchived: false,
  }));
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: "עו״ש",
  savings: "חיסכון",
  cash: "מזומן",
  credit_card: "כרטיס אשראי",
  brokerage: "תיק השקעות",
  pension: "פנסיה",
  education_fund: "קרן השתלמות",
  loan: "הלוואה",
  other_asset: "נכס אחר",
  other_liability: "התחייבות אחרת",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  debit_card: "כרטיס חיוב",
  credit_card: "כרטיס אשראי",
  apple_pay: "Apple Pay",
  bit: "ביט",
  cash: "מזומן",
  bank_transfer: "העברה בנקאית",
  standing_order: "הוראת קבע",
  other: "אחר",
};

export const TX_KIND_LABELS: Record<string, string> = {
  expense: "הוצאה",
  income: "הכנסה",
  transfer: "העברה",
  refund: "החזר",
  balance_adjustment: "עדכון יתרה",
  investment_buy: "קנייה",
  investment_sell: "מכירה",
  dividend: "דיבידנד",
  investment_fee: "עמלה",
  investment_opening: "פוזיציה קיימת",
  stock_split: "פיצול מניה",
};
