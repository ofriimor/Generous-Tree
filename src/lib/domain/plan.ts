import { D, Decimal, formatMoney, sum, toMoneyString, ZERO, type DecimalString } from "@/lib/money";

const ils = (d: Decimal.Value) => formatMoney(D(d).toDecimalPlaces(0), "ILS", { decimals: 0 });
import { allocateGoals, projectGoal } from "./goals";
import type { FinancialProfile, Goal } from "./types";

/**
 * Initial personal financial plan, generated from what the user told us in
 * onboarding. Every number carries an explanation of how it was calculated.
 */

export const EXPENSE_FIELDS: { key: string; label: string; essential: boolean }[] = [
  { key: "housing", label: "שכירות / משכנתא", essential: true },
  { key: "utilities", label: "חשבונות (חשמל, מים, ארנונה)", essential: true },
  { key: "groceries", label: "סופר וקניות לבית", essential: true },
  { key: "transport", label: "תחבורה ורכב", essential: true },
  { key: "restaurants", label: "מסעדות ואוכל בחוץ", essential: false },
  { key: "shopping", label: "קניות ואופנה", essential: false },
  { key: "entertainment", label: "בילויים", essential: false },
  { key: "subscriptions", label: "מנויים", essential: false },
  { key: "health", label: "בריאות", essential: true },
  { key: "education", label: "לימודים", essential: true },
  { key: "travel", label: "טיולים וחופשות", essential: false },
  { key: "debt", label: "החזרי הלוואות", essential: true },
  { key: "other", label: "הוצאות קבועות אחרות", essential: false },
];

export interface PlanInputBalances {
  liquid: DecimalString;
  emergencyFund: DecimalString;
  investments: DecimalString;
  restricted: DecimalString;
  debt: DecimalString;
  creditCardDebt: DecimalString;
}

export interface PlanLine {
  label: string;
  value: DecimalString;
  explanation: string;
}

export interface PlanResult {
  netWorth: PlanLine;
  monthlyIncome: PlanLine;
  monthlyExpenses: PlanLine;
  disposable: PlanLine;
  savingsRate: { value: DecimalString | null; explanation: string };
  recommendedSavingsRate: { value: DecimalString; explanation: string };
  recommendedMonthlySavings: PlanLine;
  emergencyFund: { target: DecimalString; current: DecimalString; months: number; explanation: string };
  budgets: { key: string; label: string; current: DecimalString; recommended: DecimalString; explanation: string }[];
  allocations: { label: string; amount: DecimalString; goalId: string | null; explanation: string }[];
  goals: { goalId: string; name: string; requiredMonthly: DecimalString; allocated: DecimalString; feasibility: string; expectedCompletion: string | null }[];
  risks: { title: string; detail: string }[];
  nextSteps: string[];
}

const round10 = (d: Decimal) => d.div(10).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(10);

export function monthlyIncomeOf(p: FinancialProfile): Decimal {
  const i = p.income;
  return sum([i.salary, i.additional, i.freelance, i.support, i.irregular].map((v) => D(v)));
}

export function monthlyExpensesOf(p: FinancialProfile): Decimal {
  return sum(Object.values(p.expenses).map((v) => D(v)));
}

export function generatePlan(profile: FinancialProfile, balances: PlanInputBalances, goals: Goal[], today: string): PlanResult {
  const income = monthlyIncomeOf(profile);
  const expenses = monthlyExpensesOf(profile);
  const disposable = income.minus(expenses);
  const savingsRate = income.gt(0) ? disposable.div(income) : null;
  const essential = sum(EXPENSE_FIELDS.filter((f) => f.essential).map((f) => D(profile.expenses[f.key])));

  // Recommended savings rate: 10%–30% depending on the user's own enjoy/save preference.
  const pref = profile.personality.enjoyVsSave ?? 50;
  let recRate = D(0.1).plus(D(0.2).times(pref).div(100));
  if (profile.personality.spendingStyle === "saver") recRate = recRate.plus(0.03);
  recRate = Decimal.min(D(0.3), recRate).toDecimalPlaces(2);
  const recSavings = round10(income.times(recRate));

  const variable = profile.income.isVariable || profile.employment === "self_employed" || profile.employment === "both";
  const efMonths = variable ? 6 : 3;
  const efTarget = round10(essential.gt(0) ? essential.times(efMonths) : expenses.times(efMonths));
  const efCurrent = D(balances.emergencyFund);

  // Budget recommendations: trim discretionary categories proportionally so spending fits income − savings.
  const spendable = income.minus(recSavings);
  const discretionaryFields = EXPENSE_FIELDS.filter((f) => !f.essential);
  const discretionary = sum(discretionaryFields.map((f) => D(profile.expenses[f.key])));
  const room = Decimal.max(ZERO, spendable.minus(essential));
  const factor = discretionary.gt(room) && discretionary.gt(0) ? room.div(discretionary) : D(1);
  const budgets = EXPENSE_FIELDS.filter((f) => D(profile.expenses[f.key]).gt(0)).map((f) => {
    const cur = D(profile.expenses[f.key]);
    const rec = f.essential ? cur : round10(cur.times(factor));
    return {
      key: f.key,
      label: f.label,
      current: toMoneyString(cur),
      recommended: toMoneyString(rec),
      explanation: f.essential
        ? "הוצאה הכרחית — נשארת כפי שהזנת."
        : factor.lt(1)
          ? `הוצאות הפנאי צומצמו ב-${D(1).minus(factor).times(100).toFixed(0)}% כדי לפנות מקום לחיסכון המומלץ.`
          : "ההוצאה הנוכחית משאירה מקום לחיסכון המומלץ — אין צורך לשנות.",
    };
  });

  // Monthly allocation of what can realistically be saved.
  const capacity = Decimal.max(ZERO, Decimal.max(disposable, ZERO));
  const allocations: PlanResult["allocations"] = [];
  let left = capacity;
  const efGap = Decimal.max(ZERO, efTarget.minus(efCurrent));
  const hasEmergencyGoal = goals.some((g) => /חירום/.test(g.name));
  if (efGap.gt(0) && left.gt(0) && !hasEmergencyGoal) {
    const toEf = round10(Decimal.min(left.times(0.5), efGap.div(12).ceil()));
    if (toEf.gt(0)) {
      allocations.push({ label: "קרן חירום", amount: toMoneyString(toEf), goalId: null, explanation: `השלמת ${ils(efGap)} חסרים בתוך כשנה, עד חצי מהחיסכון החודשי.` });
      left = left.minus(toEf);
    }
  }
  const projections = goals.map((g) => projectGoal(g, today));
  const alloc = allocateGoals(projections, left);
  for (const a of alloc.allocations) {
    const g = goals.find((x) => x.id === a.goalId)!;
    if (a.allocated.gt(0)) {
      allocations.push({ label: g.name, amount: toMoneyString(round10(a.allocated)), goalId: g.id, explanation: a.fullyFunded ? "ההפקדה הנדרשת כדי לעמוד ביעד בזמן." : "זה מה שנשאר לפי סדר העדיפויות — היעד ידרוש התאמה." });
      left = left.minus(a.allocated);
    }
  }
  if (left.gt(50)) {
    const risk = profile.personality.riskTolerance ?? 3;
    allocations.push({
      label: risk >= 3 ? "השקעה לטווח ארוך" : "חיסכון גמיש",
      amount: toMoneyString(round10(left)),
      goalId: null,
      explanation: risk >= 3 ? "יתרה אחרי היעדים. לפי רמת הסיכון שבחרת, אפיק לטווח ארוך יכול להתאים." : "יתרה אחרי היעדים, בחיסכון נזיל ובטוח.",
    });
  }

  const risks: PlanResult["risks"] = [];
  if (disposable.lt(0)) risks.push({ title: "ההוצאות גבוהות מההכנסות", detail: `לפי מה שהזנת, יש פער של ${ils(disposable.neg())} בחודש.` });
  if (efCurrent.lt(efTarget.div(3))) risks.push({ title: "קרן חירום קטנה", detail: "הוצאה לא צפויה עלולה לדחוף לחוב או לפגוע ביעדים." });
  if (D(balances.creditCardDebt).gt(0)) risks.push({ title: "חוב בכרטיס אשראי", detail: "חוב מתגלגל בכרטיס אשראי הוא בדרך כלל החוב היקר ביותר." });
  const debtPayments = D(profile.expenses.debt);
  if (income.gt(0) && debtPayments.div(income).gt(0.3)) risks.push({ title: "החזרי חוב גבוהים", detail: "יותר מ-30% מההכנסה הולכים להחזרים." });
  if (variable) risks.push({ title: "הכנסה משתנה", detail: "כדאי לתכנן לפי חודש חלש ולא לפי חודש ממוצע." });
  if (alloc.shortfall.gt(0)) risks.push({ title: "יעדים מתחרים", detail: `חסרים ${ils(alloc.shortfall)} בחודש כדי לממן את כל היעדים בזמן.` });

  const nextSteps: string[] = [];
  if (efGap.gt(0)) nextSteps.push("לפתוח (או לסמן) חשבון חיסכון נפרד לקרן החירום.");
  if (D(balances.creditCardDebt).gt(0)) nextSteps.push("לסגור את חוב כרטיס האשראי לפני השקעות חדשות.");
  if (factor.lt(1)) nextSteps.push("להגדיר תקציבים לקטגוריות הפנאי לפי ההמלצה.");
  nextSteps.push("לחבר את Apple Pay או להזין פעולות כדי שהתמונה תתעדכן מעצמה.");
  if (goals.length === 0) nextSteps.push("להגדיר לפחות יעד אחד שחשוב לך.");

  return {
    netWorth: {
      label: "שווי נקי",
      value: toMoneyString(D(balances.liquid).plus(balances.investments).plus(balances.restricted).minus(balances.debt)),
      explanation: "נכסים נזילים + השקעות + חסכונות ארוכי טווח, פחות הלוואות וחובות.",
    },
    monthlyIncome: { label: "הכנסה חודשית", value: toMoneyString(income), explanation: "סכום כל מקורות ההכנסה שהזנת (נטו)." },
    monthlyExpenses: { label: "הוצאות חודשיות", value: toMoneyString(expenses), explanation: "סכום ההוצאות החודשיות המשוערות שהזנת." },
    disposable: { label: "פנוי בכל חודש", value: toMoneyString(disposable), explanation: "הכנסה פחות הוצאות." },
    savingsRate: { value: savingsRate ? savingsRate.toFixed(4) : null, explanation: "הסכום הפנוי חלקי ההכנסה." },
    recommendedSavingsRate: {
      value: recRate.toFixed(2),
      explanation: "בין 10% ל-30%, לפי האיזון שבחרת בין ליהנות היום לבין לחסוך למחר.",
    },
    recommendedMonthlySavings: { label: "יעד חיסכון חודשי", value: toMoneyString(recSavings), explanation: `${recRate.times(100).toFixed(0)}% מההכנסה החודשית.` },
    emergencyFund: {
      target: toMoneyString(efTarget),
      current: toMoneyString(efCurrent),
      months: efMonths,
      explanation: `${efMonths} חודשים של הוצאות הכרחיות${variable ? " (6 בגלל הכנסה משתנה)" : ""}.`,
    },
    budgets,
    allocations,
    goals: projections.map((p) => {
      const a = alloc.allocations.find((x) => x.goalId === p.goal.id);
      return {
        goalId: p.goal.id,
        name: p.goal.name,
        requiredMonthly: toMoneyString(p.requiredMonthly),
        allocated: toMoneyString(a?.allocated ?? ZERO),
        feasibility: a ? (a.fullyFunded ? "on_track" : "at_risk") : p.feasibility,
        expectedCompletion: p.expectedCompletion,
      };
    }),
    risks,
    nextSteps,
  };
}
