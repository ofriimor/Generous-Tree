import { z } from "zod";
import { normalizeMerchant, sameMerchant } from "./merchant";
import type { CategorizationMethod, Category, MerchantRule, Transaction } from "./types";

/**
 * Hybrid categorization: user rules → learned corrections → history →
 * keywords → AI → review. The AI step only runs when nothing cheaper is
 * confident, and may only choose from the user's own categories.
 */

export interface CategorizeInput {
  merchant: string | null;
  notes?: string | null;
  amount?: string;
  kind: "expense" | "income" | "refund";
}

export interface CategorizeResult {
  categoryId: string | null;
  subcategoryId: string | null;
  confidence: number;
  method: CategorizationMethod;
  normalizedMerchant: string;
  explanation: string;
  requiresReview: boolean;
}

export const REVIEW_THRESHOLD = 0.7;

export const aiCategorySchema = z.object({
  category_id: z.string().nullable(),
  subcategory_id: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  normalized_merchant: z.string().max(80),
  explanation: z.string().max(200),
  requires_review: z.boolean(),
});
export type AiCategoryOutput = z.infer<typeof aiCategorySchema>;

export type AiClassifier = (
  input: CategorizeInput & { normalizedMerchant: string },
  categories: Pick<Category, "id" | "name" | "parentId" | "kind">[],
) => Promise<AiCategoryOutput | null>;

/** Keyword → hints matched against the user's own category names. */
const KEYWORDS: { words: string[]; hints: RegExp }[] = [
  { words: ["wolt", "וולט", "10bis", "תן ביס", "cibus", "סיבוס", "mcdonald", "מקדונלד", "burger", "בורגר", "pizza", "פיצה", "cafe", "קפה", "aroma", "ארומה", "cofix", "קופיקס", "japanika", "סושי", "restaurant", "מסעדה", "falafel", "פלאפל", "שווארמה"], hints: /אוכל|מסעד/ },
  { words: ["shufersal", "שופרסל", "rami levy", "רמי לוי", "victory", "ויקטורי", "yochananof", "יוחננוף", "osher ad", "אושר עד", "am pm", "am:pm", "tiv taam", "טיב טעם", "mega", "מגה", "carrefour", "קרפור", "סופר", "מכולת"], hints: /סופר|קניות לבית|מכולת/ },
  { words: ["paz", "פז", "delek", "דלק", "sonol", "סונול", "ten", "yellow", "ילו", "דור אלון", "pango", "פנגו", "cellopark", "סלופארק", "חניון", "parking", "מוסך", "טסט"], hints: /רכב|דלק/ },
  { words: ["rav kav", "רב קו", "רב-קו", "gett", "גט", "uber", "yango", "יאנגו", "moovit", "מוביט", "רכבת", "israel railways", "אגד", "egged", "דן", "bird", "lime"], hints: /תחבורה/ },
  { words: ["netflix", "נטפליקס", "spotify", "ספוטיפיי", "apple.com", "icloud", "youtube", "disney", "chatgpt", "openai", "anthropic", "claude", "yes", "hot", "partner", "פרטנר", "cellcom", "סלקום", "golan", "גולן"], hints: /מנוי/ },
  { words: ["zara", "זארה", "h&m", "castro", "קסטרו", "fox", "פוקס", "renuar", "רנואר", "terminal x", "טרמינל", "shein", "asos", "nike", "adidas"], hints: /בגד|אופנה/ },
  { words: ["super pharm", "super-pharm", "סופר פארם", "be", "maccabi", "מכבי", "clalit", "כללית", "meuhedet", "מאוחדת", "leumit", "לאומית", "pharmacy", "בית מרקחת"], hints: /בריאות/ },
  { words: ["barber", "ספר", "מספרה", "קוסמטיק", "nails", "ציפורניים", "sabon", "סבון", "laline", "ללין"], hints: /טיפוח/ },
  { words: ["cinema", "סינמה", "yes planet", "יס פלאנט", "cinema city", "סינמה סיטי", "eventim", "לאן", "leaan", "zappa", "זאפה", "bar", "בר", "פאב"], hints: /בילוי/ },
  { words: ["el al", "אל על", "israir", "ישראייר", "arkia", "ארקיע", "booking", "airbnb", "expedia", "wizz", "ryanair", "hotel", "מלון"], hints: /טיול|חופש/ },
  { words: ["electric", "חברת החשמל", "iec", "מי ", "תאגיד מים", "ארנונה", "עירייה", "municipality", "bezeq", "בזק", "גז", "supergas", "אמישראגז"], hints: /חשבונות|מגורים/ },
  { words: ["udemy", "coursera", "אוניברסיט", "university", "מכללה", "college", "steimatzky", "סטימצקי", "צומת ספרים"], hints: /לימוד/ },
  { words: ["pet", "חיות", "zoo", "petshop", "פט שופ", "וטרינר", "vet"], hints: /חיות|מחמד/ },
  { words: ["gift", "מתנה", "מתנות"], hints: /מתנ/ },
  { words: ["משכורת", "salary", "שכר"], hints: /משכורת|שכר/ },
];

function matchRule(rules: MerchantRule[], norm: string, origin: MerchantRule["origin"]): MerchantRule | undefined {
  const candidates = rules.filter((r) => r.origin === origin);
  return (
    candidates.find((r) => r.matchType === "exact" && r.pattern === norm) ??
    candidates.find((r) => r.matchType === "exact" && sameMerchant(r.pattern, norm)) ??
    candidates.filter((r) => r.matchType === "contains" && r.pattern && norm.includes(r.pattern)).sort((a, b) => b.pattern.length - a.pattern.length)[0]
  );
}

export function categorizeDeterministic(
  input: CategorizeInput,
  ctx: { categories: Category[]; rules: MerchantRule[]; history: Transaction[] },
): CategorizeResult {
  const norm = normalizeMerchant(input.merchant);
  const wantKind = input.kind === "income" ? "income" : "expense";
  const cats = ctx.categories.filter((c) => !c.isArchived && c.kind === wantKind);
  const valid = new Set(cats.map((c) => c.id));
  const base = { normalizedMerchant: norm, subcategoryId: null as string | null };

  if (norm) {
    const userRule = matchRule(ctx.rules, norm, "user");
    if (userRule && valid.has(userRule.categoryId)) {
      return { ...base, categoryId: userRule.categoryId, subcategoryId: userRule.subcategoryId, confidence: 1, method: "user_rule", explanation: "לפי כלל שהגדרת", requiresReview: false };
    }
    const learned = matchRule(ctx.rules, norm, "learned");
    if (learned && valid.has(learned.categoryId)) {
      return { ...base, categoryId: learned.categoryId, subcategoryId: learned.subcategoryId, confidence: 0.95, method: "learned", explanation: "לפי תיקון קודם שלך", requiresReview: false };
    }
    // History: consistent past categorization of the same merchant.
    const counts = new Map<string, number>();
    let total = 0;
    for (const t of ctx.history) {
      if (!t.categoryId || !valid.has(t.categoryId) || !sameMerchant(normalizeMerchant(t.merchant), norm)) continue;
      counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
      total += 1;
    }
    if (total >= 2) {
      const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
      const share = n / total;
      if (share >= 0.75) {
        return { ...base, categoryId: top, confidence: 0.75 + 0.15 * share, method: "history", explanation: `כמו ${n} פעולות קודמות אצל אותו בית עסק`, requiresReview: false };
      }
    }
  }

  const haystack = `${norm} ${(input.notes ?? "").toLowerCase()}`;
  for (const k of KEYWORDS) {
    if (!k.words.some((w) => haystack.includes(w.toLowerCase()))) continue;
    const cat = cats.find((c) => k.hints.test(c.name));
    if (cat) return { ...base, categoryId: cat.id, confidence: 0.8, method: "keyword", explanation: "זוהה לפי שם בית העסק", requiresReview: false };
  }

  return { ...base, categoryId: null, confidence: 0, method: "none", explanation: "לא נמצאה התאמה", requiresReview: true };
}

export async function categorize(
  input: CategorizeInput,
  ctx: { categories: Category[]; rules: MerchantRule[]; history: Transaction[]; ai?: AiClassifier | null },
): Promise<CategorizeResult> {
  const det = categorizeDeterministic(input, ctx);
  if (det.confidence >= REVIEW_THRESHOLD || !ctx.ai || !det.normalizedMerchant) return det;
  const wantKind = input.kind === "income" ? "income" : "expense";
  const cats = ctx.categories.filter((c) => !c.isArchived && c.kind === wantKind);
  try {
    const raw = await ctx.ai(
      { ...input, normalizedMerchant: det.normalizedMerchant },
      cats.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId, kind: c.kind })),
    );
    const parsed = aiCategorySchema.safeParse(raw);
    if (!parsed.success) return det;
    const out = parsed.data;
    const valid = new Set(cats.map((c) => c.id));
    // The model may only pick the user's own categories; anything else is discarded.
    if (!out.category_id || !valid.has(out.category_id)) return det;
    const sub = out.subcategory_id && ctx.categories.some((c) => c.id === out.subcategory_id && c.parentId === out.category_id) ? out.subcategory_id : null;
    const confidence = Math.min(out.confidence, 0.9);
    return {
      categoryId: out.category_id,
      subcategoryId: sub,
      confidence,
      method: "ai",
      normalizedMerchant: det.normalizedMerchant,
      explanation: out.explanation.slice(0, 200),
      requiresReview: out.requires_review || confidence < REVIEW_THRESHOLD,
    };
  } catch {
    return det;
  }
}

/** Rule to store when the user corrects a category, so the next one is automatic. */
export function learnedRuleFromCorrection(merchant: string | null, categoryId: string, subcategoryId: string | null) {
  const pattern = normalizeMerchant(merchant);
  if (!pattern) return null;
  return { pattern, matchType: "exact" as const, categoryId, subcategoryId, origin: "learned" as const };
}
