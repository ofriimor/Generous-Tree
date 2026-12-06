import { D, Decimal, formatMoney, formatPercent, sum, toMoneyString, ZERO } from "@/lib/money";
import { projectGoal } from "./goals";
import { accountClass, computeBalances } from "./ledger";
import { addDays, endOfMonth, localDate, startOfMonth } from "./periods";
import type { PortfolioSummary } from "./portfolio";
import { budgetStatuses, cashflow, categoryBreakdown, detectPossibleDuplicates, detectRecurring, detectUnusual, type FinanceData } from "./reports";
import type { Goal, Insight } from "./types";

/**
 * Deterministic insights engine. Every insight is computed from the
 * user's ledger; the LLM (if enabled) may only rephrase, never invent.
 * `key` is stable so the same finding is not raised twice.
 */
export type InsightDraft = Omit<Insight, "id" | "userId" | "status" | "createdAt">;

export const INSIGHT_TYPES: Record<string, string> = {
  category_increase: "עלייה בהוצאה בקטגוריה",
  category_decrease: "שיפור בהוצאות",
  subscriptions: "מנויים קבועים",
  subscription_price: "שינוי מחיר במנוי",
  budget: "מעקב תקציב",
  duplicate: "חיוב כפול אפשרי",
  savings_rate: "שיעור חיסכון",
  emergency_fund: "קרן חירום",
  goal_delay: "עיכוב ביעד",
  concentration: "ריכוזיות בתיק",
  unusual: "הוצאה חריגה",
  upcoming: "חיוב צפוי",
  eating_out: "אוכל בחוץ",
};

const fm = (d: Decimal) => formatMoney(d, "ILS", { decimals: 0 });

export function generateInsights(
  data: FinanceData,
  today: string,
  ctx: { goals: Goal[]; portfolio: PortfolioSummary | null; enabledTypes?: Record<string, boolean> },
): InsightDraft[] {
  const out: InsightDraft[] = [];
  const month = today.slice(0, 7);
  const thisMonth = { start: startOfMonth(today), end: endOfMonth(today) };
  const lastMonthStart = startOfMonth(addDays(thisMonth.start, -1));
  const lastMonth = { start: lastMonthStart, end: endOfMonth(lastMonthStart) };
  const cats = new Map(data.categories.map((c) => [c.id, c]));
  const topGoal = ctx.goals
    .filter((g) => g.status === "active")
    .sort((a, b) => ({ high: 0, medium: 1, low: 2 })[a.priority] - ({ high: 0, medium: 1, low: 2 })[b.priority])[0];
  const dayOfMonth = Number(today.slice(8, 10));

  // Month-over-month category changes (compare equivalent elapsed days to be fair).
  const elapsedLast = { start: lastMonth.start, end: addDays(lastMonth.start, dayOfMonth - 1) > lastMonth.end ? lastMonth.end : addDays(lastMonth.start, dayOfMonth - 1) };
  const mtd = { start: thisMonth.start, end: today };
  const slices = categoryBreakdown(data, mtd, elapsedLast);
  const prevSlices = categoryBreakdown(data, elapsedLast, null);
  for (const s of slices) {
    if (!s.categoryId || s.previous.lte(0)) continue;
    const diff = s.amount.minus(s.previous);
    if (diff.gt(150) && s.change && s.change.gt(0.25)) {
      out.push({
        key: `category_increase:${s.categoryId}:${month}`,
        type: "category_increase",
        severity: "attention",
        title: `ההוצאה על ${s.name} עלתה`,
        detected: `מתחילת החודש הוצאת ${fm(s.amount)} על ${s.name}, ${fm(diff)} יותר מאשר באותה תקופה בחודש שעבר.`,
        whyItMatters: "שינוי מתמשך בקטגוריה אחת יכול לשנות את התקציב החודשי כולו.",
        action: `שווה להעיף מבט על הפעולות ב${s.name} ולראות אם יש משהו שלא היה מתוכנן.`,
        estimatedMonthlyImpact: toMoneyString(diff),
        goalId: topGoal?.id ?? null,
      });
    }
  }
  for (const p of prevSlices) {
    if (!p.categoryId || dayOfMonth < 20) continue;
    const cur = slices.find((s) => s.categoryId === p.categoryId)?.amount ?? ZERO;
    const saved = p.amount.minus(cur);
    if (saved.gt(150) && cats.get(p.categoryId) && !cats.get(p.categoryId)!.isEssential) {
      out.push({
        key: `category_decrease:${p.categoryId}:${month}`,
        type: "category_decrease",
        severity: "positive",
        title: "יפה מאוד",
        detected: `החודש הוצאת ${fm(saved)} פחות על ${p.name} לעומת החודש הקודם.`,
        whyItMatters: "חיסכון קבוע בקטגוריה אחת מצטבר לסכום משמעותי לאורך שנה.",
        action: topGoal ? `אפשר להעביר את ההפרש ליעד "${topGoal.name}".` : "אפשר להעביר את ההפרש לחיסכון.",
        estimatedMonthlyImpact: toMoneyString(saved),
        goalId: topGoal?.id ?? null,
      });
    }
  }

  // Eating out: average of the last 3 full months.
  const foodCat = data.categories.find((c) => /אוכל|מסעד/.test(c.name) && c.kind === "expense");
  if (foodCat) {
    const start = startOfMonth(addDays(thisMonth.start, -85));
    const range = { start, end: addDays(thisMonth.start, -1) };
    const total = sum(
      data.entries.filter((e) => e.nominal === "expense" && e.categoryId === foodCat.id && localDate(e.occurredAt) >= range.start && localDate(e.occurredAt) <= range.end).map((e) => e.amountBase),
    );
    const avg = total.div(3);
    if (avg.gt(600)) {
      const impact = avg.times(0.2).toDecimalPlaces(0);
      out.push({
        key: `eating_out:${month}`,
        type: "eating_out",
        severity: "info",
        title: "אוכל בחוץ",
        detected: `בשלושת החודשים האחרונים הוצאת בממוצע ${fm(avg)} בחודש על ${foodCat.name}.`,
        whyItMatters: `הפחתה של 20% יכולה לפנות כ-${fm(impact)} בחודש, שהם כ-${fm(impact.times(12))} בשנה.`,
        action: "אפשר להגדיר תקציב חודשי לקטגוריה ולקבל תזכורת עדינה כשמתקרבים אליו.",
        estimatedMonthlyImpact: toMoneyString(impact),
        goalId: topGoal?.id ?? null,
      });
    }
  }

  // Recurring payments and subscriptions.
  const recurring = detectRecurring(data, today);
  const subs = recurring.filter((r) => r.isSubscription);
  if (subs.length >= 2) {
    const total = sum(subs.map((s) => s.lastAmount));
    out.push({
      key: `subscriptions:${month}:${subs.length}`,
      type: "subscriptions",
      severity: "info",
      title: "המנויים שלך",
      detected: `יש לך ${subs.length} מנויים קבועים בסכום כולל של ${fm(total)} בחודש.`,
      whyItMatters: "מנויים מתחדשים מעצמם, וקל לשכוח מהם.",
      action: "שווה לבדוק אם כולם עדיין שימושיים.",
      estimatedMonthlyImpact: null,
      goalId: null,
    });
  }
  for (const r of recurring.filter((x) => x.priceChanged && x.previousAmount)) {
    const diff = r.lastAmount.minus(r.previousAmount!);
    out.push({
      key: `subscription_price:${r.key}:${r.lastDate}`,
      type: "subscription_price",
      severity: diff.gt(0) ? "attention" : "positive",
      title: `שינוי מחיר ב${r.merchant}`,
      detected: `החיוב האחרון היה ${fm(r.lastAmount)}, לעומת ${fm(r.previousAmount!)} בפעם הקודמת.`,
      whyItMatters: "עליות מחיר קטנות במנויים מצטברות לאורך השנה.",
      action: diff.gt(0) ? "אפשר לבדוק אם יש מסלול זול יותר או מבצע." : "החיוב ירד — אין צורך לעשות דבר.",
      estimatedMonthlyImpact: toMoneyString(diff.abs()),
      goalId: null,
    });
  }
  for (const r of recurring) {
    if (r.nextExpected > today && r.nextExpected <= addDays(today, 5)) {
      out.push({
        key: `upcoming:${r.key}:${r.nextExpected}`,
        type: "upcoming",
        severity: "info",
        title: "חיוב צפוי בקרוב",
        detected: `בסביבות ${r.nextExpected.slice(8, 10)}/${r.nextExpected.slice(5, 7)} צפוי חיוב של כ-${fm(r.averageAmount)} מ${r.merchant}.`,
        whyItMatters: "כדאי שתהיה יתרה מספקת בחשבון.",
        action: "אין צורך לעשות דבר אם היתרה מספיקה.",
        estimatedMonthlyImpact: null,
        goalId: null,
      });
    }
  }

  // Budgets.
  for (const b of budgetStatuses(data, today, today)) {
    if (b.state === "ok" || !b.category) continue;
    out.push({
      key: `budget:${b.budget.categoryId}:${month}:${b.state}`,
      type: "budget",
      severity: "attention",
      title: b.state === "over" ? `עברת את התקציב של ${b.category.name}` : `מתקרבים לתקציב של ${b.category.name}`,
      detected: `השתמשת ב-${formatPercent(b.used, { decimals: 0 })} מתקציב ${b.category.name} (${fm(b.spent)} מתוך ${fm(b.amount)}).`,
      whyItMatters: b.projected ? `בקצב הנוכחי ההוצאה צפויה להגיע לכ-${fm(b.projected)} עד סוף החודש.` : "התקציב עוזר לשמור על החיסכון החודשי.",
      action: b.state === "over" ? "אפשר לעדכן את התקציב אם הוא לא מציאותי, או להאט עד סוף החודש." : "עוד יש מקום — שווה לשים לב בימים הקרובים.",
      estimatedMonthlyImpact: b.projected ? toMoneyString(Decimal.max(ZERO, b.projected.minus(b.amount))) : null,
      goalId: null,
    });
  }

  // Possible duplicates.
  for (const [a, b] of detectPossibleDuplicates(data, { start: addDays(today, -30), end: today })) {
    out.push({
      key: `duplicate:${[a.id, b.id].sort().join(":")}`,
      type: "duplicate",
      severity: "attention",
      title: "ייתכן שיש חיוב כפול",
      detected: `שתי פעולות זהות של ${fm(D(a.amount).times(a.fxRate))} ב${a.merchant} בהפרש של עד יומיים.`,
      whyItMatters: "חיוב כפול מנפח את ההוצאות, ולפעמים הוא באמת טעות של בית העסק.",
      action: "אפשר למחוק את הכפילות, או להשאיר אם היו שתי רכישות.",
      estimatedMonthlyImpact: null,
      goalId: null,
    });
  }

  // Unusual spending.
  for (const t of detectUnusual(data, { start: addDays(today, -14), end: today }, today)) {
    out.push({
      key: `unusual:${t.id}`,
      type: "unusual",
      severity: "info",
      title: "הוצאה גבוהה מהרגיל",
      detected: `${t.merchant ?? "פעולה"} ב-${fm(D(t.amount).times(t.fxRate))} — גבוה בהרבה מההוצאה הרגילה שלך בקטגוריה.`,
      whyItMatters: "הוצאות חד-פעמיות גדולות משפיעות על החיסכון של החודש.",
      action: "אם זו הוצאה מתוכננת, הכול בסדר. אם לא — שווה לבדוק.",
      estimatedMonthlyImpact: null,
      goalId: null,
    });
  }

  // Savings-rate trend (full months only).
  const prevRates: Decimal[] = [];
  for (let i = 1; i <= 3; i++) {
    const s = startOfMonth(addDays(thisMonth.start, -1 - 28 * (i - 1)));
    const m = { start: startOfMonth(s), end: endOfMonth(s) };
    const cf = cashflow(data, m);
    if (cf.savingsRate) prevRates.push(cf.savingsRate);
  }
  if (prevRates.length >= 3) {
    const [last, ...earlier] = prevRates;
    const avgEarlier = sum(earlier).div(earlier.length);
    if (last!.lt(avgEarlier.minus(0.07))) {
      out.push({
        key: `savings_rate:down:${month}`,
        type: "savings_rate",
        severity: "attention",
        title: "שיעור החיסכון ירד",
        detected: `בחודש שעבר חסכת ${formatPercent(last!, { decimals: 0 })} מההכנסה, לעומת ממוצע של ${formatPercent(avgEarlier, { decimals: 0 })} בחודשים שלפניו.`,
        whyItMatters: "שיעור החיסכון הוא המדד שהכי משפיע על הקצב שבו מגיעים ליעדים.",
        action: "אפשר לבדוק במסך ניהול כסף איזו קטגוריה גדלה.",
        estimatedMonthlyImpact: null,
        goalId: topGoal?.id ?? null,
      });
    } else if (last!.gt(avgEarlier.plus(0.07))) {
      out.push({
        key: `savings_rate:up:${month}`,
        type: "savings_rate",
        severity: "positive",
        title: "חסכת יותר מהרגיל",
        detected: `בחודש שעבר חסכת ${formatPercent(last!, { decimals: 0 })} מההכנסה — יותר מהממוצע שלך (${formatPercent(avgEarlier, { decimals: 0 })}).`,
        whyItMatters: "הרגל חיסכון עקבי הוא מה שבונה את העתיד.",
        action: topGoal ? `זה זמן טוב להגדיל את ההפקדה ל"${topGoal.name}".` : "זה זמן טוב להגדיר יעד חדש.",
        estimatedMonthlyImpact: null,
        goalId: topGoal?.id ?? null,
      });
    }
  }

  // Emergency fund vs. 3 months of expenses.
  const balances = computeBalances(data.accounts, data.entries);
  const liquid = sum(data.accounts.filter((a) => accountClass(a.type) === "liquid").map((a) => balances.get(a.id)?.cashBase ?? ZERO));
  const threeMonths = cashflow(data, { start: addDays(thisMonth.start, -90), end: addDays(thisMonth.start, -1) }).expenses;
  if (threeMonths.gt(0) && liquid.lt(threeMonths)) {
    out.push({
      key: `emergency_fund:${month}`,
      type: "emergency_fund",
      severity: "attention",
      title: "קרן החירום עדיין קטנה",
      detected: `הכסף הנזיל שלך (${fm(liquid)}) מכסה פחות משלושה חודשי הוצאות (${fm(threeMonths)}).`,
      whyItMatters: "קרן חירום מונעת מהוצאה לא צפויה להפוך לחוב.",
      action: "אפשר להגדיר יעד קרן חירום ולהפריש אליו סכום קבוע.",
      estimatedMonthlyImpact: null,
      goalId: ctx.goals.find((g) => /חירום/.test(g.name))?.id ?? null,
    });
  }

  // Goals at risk.
  for (const g of ctx.goals.filter((x) => x.status === "active")) {
    const p = projectGoal(g, today);
    if (p.feasibility === "at_risk") {
      out.push({
        key: `goal_delay:${g.id}:${month}`,
        type: "goal_delay",
        severity: "attention",
        title: `"${g.name}" צפוי להתעכב`,
        detected: `כדי להגיע ליעד בזמן צריך להפריש ${fm(p.requiredMonthly)} בחודש, וכרגע מתוכננים ${fm(p.plannedMonthly)}.`,
        whyItMatters: p.expectedCompletion ? `בקצב הנוכחי היעד יושג בסביבות ${p.expectedCompletion.slice(5, 7)}/${p.expectedCompletion.slice(0, 4)}.` : "בקצב הנוכחי היעד לא יושג.",
        action: "אפשר להגדיל את ההפקדה, להזיז את תאריך היעד או לשנות את סדר העדיפויות.",
        estimatedMonthlyImpact: toMoneyString(p.gapMonthly),
        goalId: g.id,
      });
    }
  }

  // Portfolio concentration (educational, not a recommendation).
  if (ctx.portfolio && ctx.portfolio.holdings.length) {
    const top = ctx.portfolio.holdings[0]!;
    const isBroad = top.security?.type === "etf" || top.security?.type === "fund";
    if (!isBroad && top.weight.gt(0.25)) {
      out.push({
        key: `concentration:${top.symbol}:${month}`,
        type: "concentration",
        severity: "info",
        title: "ריכוזיות בתיק ההשקעות",
        detected: `${top.symbol} מהווה ${formatPercent(top.weight, { decimals: 0 })} מהתיק.`,
        whyItMatters: "כשחלק גדול מהתיק תלוי בחברה אחת, תנודה בה משפיעה מאוד על כל התיק.",
        action: "זה מידע לימודי בלבד ולא המלצה. אפשר לקרוא על פיזור סיכונים או להתייעץ עם יועץ מורשה.",
        estimatedMonthlyImpact: null,
        goalId: null,
      });
    }
  }

  const enabled = ctx.enabledTypes ?? {};
  return out.filter((i) => enabled[i.type] !== false);
}

const severityRank = { attention: 0, positive: 1, info: 2 } as const;

/** One insight for the home screen: actionable first, then encouraging. */
export function pickDailyInsight<T extends Pick<Insight, "severity" | "status" | "createdAt" | "key">>(insights: T[], today: string): T | null {
  const live = insights.filter((i) => i.status === "new" || i.status === "saved");
  if (!live.length) return null;
  const seed = Number(today.replace(/-/g, "")) % Math.max(1, live.length);
  const sorted = [...live].sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || b.createdAt.localeCompare(a.createdAt));
  const top = sorted.filter((i) => i.severity === sorted[0]!.severity);
  return top[seed % top.length] ?? sorted[0]!;
}
