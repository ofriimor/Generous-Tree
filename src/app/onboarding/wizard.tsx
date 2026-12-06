"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Pencil, Plus, Sprout, X } from "lucide-react";
import { useEffect, useMemo, useState, useTransition } from "react";
import { submitOnboarding } from "@/app/actions";
import { CategoryBadge, Icon } from "@/components/ui/icon";
import { AmountInput, Chip, Scale, Toggle } from "@/components/ui/inputs";
import { Button, Field, Input, Progress, cn } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/feedback";
import { CATEGORY_COLORS, CATEGORY_ICONS, DEFAULT_CATEGORIES } from "@/lib/domain/defaults";
import { EXPENSE_FIELDS } from "@/lib/domain/plan";
import { formatMoney, parseAmount, sum } from "@/lib/money";

type Cat = { key: string; name: string; icon: string; color: string; kind: "expense" | "income"; isEssential: boolean; enabled: boolean; budget: string; expenseField?: string; subcategories: string };
type GoalDraft = { key: string; name: string; icon: string; targetAmount: string; horizon: "6m" | "1y" | "3y" | "5y" | "10y"; priority: "high" | "medium" | "low" };

interface State {
  step: number;
  displayName: string;
  age: string;
  employment: string | null;
  grammaticalGender: "f" | "m" | "neutral";
  preferredCurrency: string;
  situation: string | null;
  improvementAreas: string[];
  income: Record<"salary" | "additional" | "freelance" | "support" | "irregular", string>;
  isVariable: boolean;
  expectedChange: "up" | "down" | "same" | null;
  expenses: Record<string, string>;
  categories: Cat[];
  assets: Record<string, string>;
  goals: GoalDraft[];
  personality: { riskTolerance: number | null; knowledge: number | null; spendingStyle: "saver" | "balanced" | "spender" | null; stress: number | null; savingDiscipline: number | null; investmentExperience: "none" | "some" | "experienced" | null; enjoyVsSave: number };
}

const initial: State = {
  step: 0,
  displayName: "",
  age: "",
  employment: null,
  grammaticalGender: "neutral",
  preferredCurrency: "ILS",
  situation: null,
  improvementAreas: [],
  income: { salary: "", additional: "", freelance: "", support: "", irregular: "" },
  isVariable: false,
  expectedChange: "same",
  expenses: {},
  categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, enabled: !["pets", "debt"].includes(c.key), budget: "", subcategories: "" })),
  assets: {},
  goals: [],
  personality: { riskTolerance: null, knowledge: null, spendingStyle: null, stress: null, savingDiscipline: null, investmentExperience: null, enjoyVsSave: 50 },
};

const STEPS = ["היכרות", "הכנסות", "הוצאות", "קטגוריות", "נכסים והתחייבויות", "שאיפות", "הסגנון שלך", "סיכום"];

const AMBITIONS: { key: string; name: string; icon: string; amount: string; horizon: GoalDraft["horizon"]; priority: GoalDraft["priority"] }[] = [
  { key: "emergency", name: "קרן חירום", icon: "shield", amount: "30000", horizon: "1y", priority: "high" },
  { key: "travel", name: "חופשה בחו״ל", icon: "plane", amount: "12000", horizon: "1y", priority: "medium" },
  { key: "apartment", name: "הון עצמי לדירה", icon: "home", amount: "400000", horizon: "5y", priority: "high" },
  { key: "independence", name: "עצמאות כלכלית", icon: "mountain", amount: "2000000", horizon: "10y", priority: "medium" },
  { key: "car", name: "קניית רכב", icon: "car", amount: "80000", horizon: "3y", priority: "medium" },
  { key: "study", name: "חיסכון ללימודים", icon: "graduation-cap", amount: "50000", horizon: "3y", priority: "medium" },
  { key: "business", name: "פתיחת עסק", icon: "rocket", amount: "100000", horizon: "3y", priority: "medium" },
  { key: "save", name: "חיסכון של 300,000 ₪", icon: "piggy-bank", amount: "300000", horizon: "5y", priority: "medium" },
  { key: "retire", name: "פרישה מוקדמת", icon: "leaf", amount: "3000000", horizon: "10y", priority: "low" },
  { key: "debt", name: "סגירת חובות", icon: "landmark", amount: "20000", horizon: "1y", priority: "high" },
];

const STORAGE = "gt-onboarding-v1";

export function OnboardingWizard() {
  const [s, setS] = useState<State>(initial);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<Cat | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE);
      if (raw) setS({ ...initial, ...JSON.parse(raw) });
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) sessionStorage.setItem(STORAGE, JSON.stringify(s));
  }, [s, loaded]);

  const set = <K extends keyof State>(k: K, v: State[K]) => setS((p) => ({ ...p, [k]: v }));
  const go = (d: number) => {
    setError(null);
    if (d > 0 && s.step === 1 && !s.displayName.trim()) return setError("איך לקרוא לך?");
    setS((p) => ({ ...p, step: Math.max(0, Math.min(STEPS.length, p.step + d)) }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const he = (f: string, m: string, n: string) => (s.grammaticalGender === "f" ? f : s.grammaticalGender === "m" ? m : n);

  const totalIncome = useMemo(() => sum(Object.values(s.income).map((v) => parseAmount(v) ?? 0)), [s.income]);
  const totalExpenses = useMemo(() => sum(Object.values(s.expenses).map((v) => parseAmount(v) ?? 0)), [s.expenses]);

  const submit = () =>
    start(async () => {
      setError(null);
      const res = await submitOnboarding({
        displayName: s.displayName,
        age: s.age ? Number(s.age) : null,
        employment: (s.employment as never) ?? null,
        preferredCurrency: s.preferredCurrency,
        grammaticalGender: s.grammaticalGender,
        situation: s.situation,
        improvementAreas: s.improvementAreas,
        income: { ...s.income, isVariable: s.isVariable, expectedChange: s.expectedChange },
        expenses: s.expenses,
        categories: s.categories
          .filter((c) => c.enabled)
          .map((c) => ({
            name: c.name,
            icon: c.icon,
            color: c.color,
            kind: c.kind,
            isEssential: c.isEssential,
            budget: c.budget || null,
            expenseField: c.expenseField,
            subcategories: c.subcategories.split(",").map((x) => x.trim()).filter(Boolean),
          })),
        assets: s.assets,
        goals: s.goals.map((g) => ({ name: g.name, icon: g.icon, targetAmount: g.targetAmount, horizon: g.horizon, priority: g.priority })),
        personality: s.personality,
      });
      if (res && !res.ok) setError(res.error);
      else sessionStorage.removeItem(STORAGE);
    });

  const step = s.step;
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col px-5 pb-32 pt-6">
      {step > 0 ? (
        <header className="mb-8">
          <div className="mb-3 flex items-center justify-between text-sm text-ink-3">
            <span>
              שלב {step} מתוך {STEPS.length}
            </span>
            <span className="font-medium text-ink-2">{STEPS[step - 1]}</span>
          </div>
          <Progress value={step / STEPS.length} label="התקדמות" />
        </header>
      ) : null}

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.25 }} className="flex-1">
          {step === 0 ? (
            <div className="flex min-h-[75dvh] flex-col items-center justify-center text-center">
              <div className="mb-8 flex size-24 items-center justify-center rounded-[32px] bg-cream text-green shadow-soft">
                <Sprout className="size-12" strokeWidth={1.6} />
              </div>
              <h1 className="text-[32px] font-bold leading-tight tracking-tight">ברוכים הבאים לעץ נדיב</h1>
              <p className="mt-4 max-w-sm text-[17px] leading-relaxed text-ink-2">כמה שאלות קצרות, ונבנה יחד תמונה ברורה של הכסף שלך ותוכנית שמתאימה לך. אפשר לדלג על כל שאלה ולחזור אליה בהמשך.</p>
              <p className="mt-3 text-sm text-ink-3">בערך 4 דקות · אפשר להשתמש בסכומים משוערים</p>
              <Button size="lg" className="mt-10 w-full max-w-xs" onClick={() => go(1)}>
                בואו נתחיל
              </Button>
            </div>
          ) : null}

          {step === 1 ? (
            <Step title="נעים להכיר" subtitle="כדי שנדבר בשפה שלך.">
              <Field label="איך לקרוא לך?" htmlFor="name">
                <Input id="name" value={s.displayName} onChange={(e) => set("displayName", e.target.value)} placeholder="שם פרטי" autoFocus maxLength={40} />
              </Field>
              <Field label="איך לפנות אליך?">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["f", "בלשון נקבה"],
                      ["m", "בלשון זכר"],
                      ["neutral", "ניסוח ניטרלי"],
                    ] as const
                  ).map(([v, l]) => (
                    <Chip key={v} selected={s.grammaticalGender === v} onClick={() => set("grammaticalGender", v)}>
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
              <Field label="גיל" htmlFor="age" hint="לא חובה — עוזר להתאים את טווחי התכנון">
                <Input id="age" inputMode="numeric" dir="ltr" className="text-end" value={s.age} onChange={(e) => set("age", e.target.value.replace(/\D/g, "").slice(0, 3))} />
              </Field>
              <Field label="מה מצב התעסוקה שלך?">
                <div className="flex flex-wrap gap-2">
                  {[
                    ["employee", "שכיר/ה"],
                    ["self_employed", "עצמאי/ת"],
                    ["both", "שכיר/ה ועצמאי/ת"],
                    ["student", "סטודנט/ית"],
                    ["soldier", "בשירות"],
                    ["unemployed", "בין עבודות"],
                    ["retired", "בפנסיה"],
                  ].map(([v, l]) => (
                    <Chip key={v} selected={s.employment === v} onClick={() => set("employment", s.employment === v ? null : v!)}>
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
              <Field label="איך היית מתאר/ת את המצב הכלכלי היום?">
                <div className="flex flex-wrap gap-2">
                  {[
                    ["tight", "צמוד, קשה לסגור חודש"],
                    ["ok", "סוגר/ת חודש, בלי הרבה מרווח"],
                    ["stable", "יציב, נשאר קצת בצד"],
                    ["strong", "חוסך/ת ומשקיע/ה באופן קבוע"],
                  ].map(([v, l]) => (
                    <Chip key={v} selected={s.situation === v} onClick={() => set("situation", v!)}>
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
              <Field label="מה היית רוצה לשפר?">
                <div className="flex flex-wrap gap-2">
                  {[
                    ["save_more", "לחסוך יותר"],
                    ["understand", "להבין לאן הכסף הולך"],
                    ["invest", "להתחיל להשקיע"],
                    ["debt", "לצאת מחובות"],
                    ["goal", "להגיע ליעד גדול"],
                    ["calm", "פחות לחץ סביב כסף"],
                  ].map(([v, l]) => (
                    <Chip
                      key={v}
                      selected={s.improvementAreas.includes(v!)}
                      onClick={() => set("improvementAreas", s.improvementAreas.includes(v!) ? s.improvementAreas.filter((x) => x !== v) : [...s.improvementAreas, v!])}
                    >
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
            </Step>
          ) : null}

          {step === 2 ? (
            <Step title="הכנסות" subtitle={`בממוצע, כמה נכנס ${he("לך", "לך", "אליך")} בחודש? סכומים נטו, אחרי מסים.`}>
              {(
                [
                  ["salary", "משכורת נטו"],
                  ["freelance", "הכנסה מעבודה עצמאית"],
                  ["additional", "הכנסות נוספות"],
                  ["support", "תמיכה קבועה (משפחה, קצבה)"],
                  ["irregular", "הכנסות לא סדירות, בממוצע חודשי"],
                ] as const
              ).map(([k, l]) => (
                <Field key={k} label={l} htmlFor={`inc-${k}`}>
                  <AmountInput id={`inc-${k}`} value={s.income[k]} onChange={(v) => set("income", { ...s.income, [k]: v })} />
                </Field>
              ))}
              <div className="flex items-center justify-between rounded-2xl bg-white p-4 shadow-soft">
                <div>
                  <p className="font-medium">ההכנסה משתנה מחודש לחודש</p>
                  <p className="text-sm text-ink-3">נתכנן לפי חודש חלש ולא לפי ממוצע</p>
                </div>
                <Toggle checked={s.isVariable} onChange={(v) => set("isVariable", v)} label="הכנסה משתנה" />
              </div>
              <Field label="בשנה הקרובה ההכנסה צפויה…">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["up", "לעלות"],
                      ["same", "להישאר דומה"],
                      ["down", "לרדת"],
                    ] as const
                  ).map(([v, l]) => (
                    <Chip key={v} selected={s.expectedChange === v} onClick={() => set("expectedChange", v)}>
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
              <Summary label="סך הכנסה חודשית" value={totalIncome.toString()} />
            </Step>
          ) : null}

          {step === 3 ? (
            <Step title="הוצאות חודשיות" subtitle="הערכה מספיקה. מה שלא ידוע — פשוט להשאיר ריק.">
              <div className="space-y-3">
                {EXPENSE_FIELDS.map((f) => (
                  <div key={f.key} className="flex items-center gap-3">
                    <label htmlFor={`exp-${f.key}`} className="min-w-0 flex-1 text-[15px] text-ink-2">
                      {f.label}
                    </label>
                    <div className="w-40 shrink-0">
                      <AmountInput id={`exp-${f.key}`} value={s.expenses[f.key] ?? ""} onChange={(v) => set("expenses", { ...s.expenses, [f.key]: v })} />
                    </div>
                  </div>
                ))}
              </div>
              <Summary label="סך הוצאות חודשיות" value={totalExpenses.toString()} />
              {totalIncome.gt(0) ? <Summary label="נשאר בכל חודש" value={totalIncome.minus(totalExpenses).toString()} tone /> : null}
            </Step>
          ) : null}

          {step === 4 ? (
            <Step title="הקטגוריות שלך" subtitle="בחרו את מה שרלוונטי. אפשר לשנות שם, אייקון וצבע, להוסיף תקציב או ליצור קטגוריה חדשה.">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {s.categories
                  .filter((c) => c.kind === "expense")
                  .map((c) => (
                    <div key={c.key} className={cn("flex items-center gap-3 rounded-2xl border bg-white p-3 transition-all", c.enabled ? "border-green/40" : "border-line opacity-60")}>
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-start" aria-pressed={c.enabled} onClick={() => set("categories", s.categories.map((x) => (x.key === c.key ? { ...x, enabled: !x.enabled } : x)))}>
                        <CategoryBadge icon={c.icon} color={c.color} size="sm" />
                        <span className="truncate text-[15px]">{c.name}</span>
                      </button>
                      <button type="button" onClick={() => setEditing(c)} className="inline-flex size-9 items-center justify-center rounded-xl text-ink-3 hover:bg-mist" aria-label={`עריכת ${c.name}`}>
                        <Pencil className="size-4" />
                      </button>
                    </div>
                  ))}
              </div>
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => {
                  const c: Cat = { key: `custom-${Date.now()}`, name: "", icon: "circle-ellipsis", color: CATEGORY_COLORS[s.categories.length % CATEGORY_COLORS.length]!, kind: "expense", isEssential: false, enabled: true, budget: "", subcategories: "" };
                  setEditing(c);
                }}
              >
                <Plus className="size-4" /> קטגוריה חדשה
              </Button>
            </Step>
          ) : null}

          {step === 5 ? (
            <Step title="מה יש לך היום" subtitle="יתרות נוכחיות, בערך. אפשר לעדכן בכל רגע מתוך האפליקציה.">
              <Group title="כסף נזיל">
                <AssetRow k="checking" label="יתרה בעו״ש" s={s} set={set} />
                <AssetRow k="savings" label="חסכונות ופיקדונות" s={s} set={set} />
                <AssetRow k="emergencyFund" label="קרן חירום (אם יש בנפרד)" s={s} set={set} />
                <AssetRow k="cash" label="מזומן" s={s} set={set} />
              </Group>
              <Group title="השקעות וחיסכון ארוך טווח">
                <AssetRow k="investments" label="תיק השקעות (שווי כולל)" s={s} set={set} hint="את ההחזקות עצמן אפשר להוסיף אחר כך במסך ההשקעות" />
                <AssetRow k="pension" label="פנסיה (לא חובה)" s={s} set={set} />
                <AssetRow k="educationFund" label="קרן השתלמות (לא חובה)" s={s} set={set} />
                <AssetRow k="otherAssets" label="נכסים אחרים" s={s} set={set} />
              </Group>
              <Group title="התחייבויות">
                <AssetRow k="creditCard" label="חיוב פתוח בכרטיס אשראי" s={s} set={set} />
                <AssetRow k="loans" label="יתרת הלוואות" s={s} set={set} />
                <AssetRow k="otherLiabilities" label="התחייבויות אחרות" s={s} set={set} />
              </Group>
            </Step>
          ) : null}

          {step === 6 ? (
            <Step title={`על מה ${he("את חולמת", "אתה חולם", "חולמים")}?`} subtitle="אפשר לבחור כמה יעדים ולהתאים את הסכום והזמן.">
              <div className="flex flex-wrap gap-2">
                {AMBITIONS.map((a) => {
                  const on = s.goals.some((g) => g.key === a.key);
                  return (
                    <Chip
                      key={a.key}
                      selected={on}
                      onClick={() =>
                        set("goals", on ? s.goals.filter((g) => g.key !== a.key) : [...s.goals, { key: a.key, name: a.name, icon: a.icon, targetAmount: a.amount, horizon: a.horizon, priority: a.priority }])
                      }
                    >
                      <Icon name={a.icon} className="size-4" />
                      {a.name}
                    </Chip>
                  );
                })}
                <Chip selected={false} onClick={() => set("goals", [...s.goals, { key: `custom-${Date.now()}`, name: "", icon: "target", targetAmount: "", horizon: "1y", priority: "medium" }])}>
                  <Plus className="size-4" /> יעד משלי
                </Chip>
              </div>
              <div className="space-y-3">
                {s.goals.map((g, i) => (
                  <div key={g.key} className="card space-y-3 p-4">
                    <div className="flex items-center gap-3">
                      <span className="flex size-10 items-center justify-center rounded-2xl bg-cream text-green">
                        <Icon name={g.icon} className="size-5" />
                      </span>
                      <Input aria-label="שם היעד" value={g.name} placeholder="שם היעד" onChange={(e) => set("goals", s.goals.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <button type="button" aria-label="הסרת יעד" className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-3 hover:bg-mist" onClick={() => set("goals", s.goals.filter((_, j) => j !== i))}>
                        <X className="size-4" />
                      </button>
                    </div>
                    <AmountInput ariaLabel="סכום היעד" value={g.targetAmount} onChange={(v) => set("goals", s.goals.map((x, j) => (j === i ? { ...x, targetAmount: v } : x)))} />
                    <div className="flex flex-wrap gap-1.5">
                      {(["6m", "1y", "3y", "5y", "10y"] as const).map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => set("goals", s.goals.map((x, j) => (j === i ? { ...x, horizon: h } : x)))}
                          className={cn("h-9 rounded-xl px-3 text-sm", g.horizon === h ? "bg-ink text-white" : "bg-mist text-ink-2")}
                        >
                          {{ "6m": "חצי שנה", "1y": "שנה", "3y": "3 שנים", "5y": "5 שנים", "10y": "10 שנים" }[h]}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1.5 text-sm">
                      <span className="me-1 self-center text-ink-3">עדיפות:</span>
                      {(["high", "medium", "low"] as const).map((p) => (
                        <button key={p} type="button" onClick={() => set("goals", s.goals.map((x, j) => (j === i ? { ...x, priority: p } : x)))} className={cn("h-8 rounded-lg px-3", g.priority === p ? "bg-green-soft font-medium text-green-deep" : "text-ink-3 hover:bg-mist")}>
                          {{ high: "גבוהה", medium: "בינונית", low: "נמוכה" }[p]}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Step>
          ) : null}

          {step === 7 ? (
            <Step title="הסגנון שלך" subtitle="אין כאן תשובות נכונות. זה עוזר לנו להתאים את ההמלצות והשפה.">
              <Field label="כמה נוח לך עם סיכון בהשקעות?">
                <Scale name="סובלנות לסיכון" value={s.personality.riskTolerance} onChange={(v) => set("personality", { ...s.personality, riskTolerance: v })} labels={["מעדיף/ה ביטחון", "מוכן/ה לתנודות"]} />
              </Field>
              <Field label="כמה ידע פיננסי יש לך?">
                <Scale name="ידע פיננסי" value={s.personality.knowledge} onChange={(v) => set("personality", { ...s.personality, knowledge: v })} labels={["מתחיל/ה", "מנוסה"]} />
              </Field>
              <Field label="כמה כסף מלחיץ אותך?">
                <Scale name="לחץ כלכלי" value={s.personality.stress} onChange={(v) => set("personality", { ...s.personality, stress: v })} labels={["רגוע/ה", "מאוד"]} />
              </Field>
              <Field label="כמה קל לך להתמיד בחיסכון?">
                <Scale name="משמעת חיסכון" value={s.personality.savingDiscipline} onChange={(v) => set("personality", { ...s.personality, savingDiscipline: v })} labels={["קשה", "קל מאוד"]} />
              </Field>
              <Field label="ההרגלים שלך">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["saver", "חוסך/ת מטבעי"],
                      ["balanced", "מאוזן/ת"],
                      ["spender", "אוהב/ת ליהנות מהכסף"],
                    ] as const
                  ).map(([v, l]) => (
                    <Chip key={v} selected={s.personality.spendingStyle === v} onClick={() => set("personality", { ...s.personality, spendingStyle: v })}>
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
              <Field label="ניסיון בהשקעות">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["none", "אין עדיין"],
                      ["some", "קצת"],
                      ["experienced", "הרבה"],
                    ] as const
                  ).map(([v, l]) => (
                    <Chip key={v} selected={s.personality.investmentExperience === v} onClick={() => set("personality", { ...s.personality, investmentExperience: v })}>
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
              <Field label="האיזון בין ליהנות היום לחסוך למחר">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={s.personality.enjoyVsSave}
                  onChange={(e) => set("personality", { ...s.personality, enjoyVsSave: Number(e.target.value) })}
                  className="w-full accent-[var(--color-green)]"
                  aria-label="איזון בין ליהנות לחסוך"
                />
                <div className="flex justify-between text-xs text-ink-3">
                  <span>ליהנות היום</span>
                  <span>לחסוך למחר</span>
                </div>
              </Field>
            </Step>
          ) : null}

          {step === 8 ? (
            <Step title={`מוכנים, ${s.displayName || "חברים"}`} subtitle="נבנה עכשיו את התוכנית הראשונה שלך — מהנתונים שמסרת, עם הסבר לכל מספר.">
              <div className="card divide-y divide-line p-0">
                <ReviewRow label="הכנסה חודשית" value={formatMoney(totalIncome, "ILS", { decimals: 0 })} />
                <ReviewRow label="הוצאות חודשיות" value={formatMoney(totalExpenses, "ILS", { decimals: 0 })} />
                <ReviewRow label="קטגוריות" value={`${s.categories.filter((c) => c.enabled).length}`} />
                <ReviewRow label="יעדים" value={s.goals.length ? s.goals.map((g) => g.name).join(", ") : "עוד לא"} />
              </div>
              <p className="text-sm leading-relaxed text-ink-3">את כל זה אפשר לשנות בכל רגע. עץ נדיב אינו יועץ פיננסי מורשה — התוכנית נועדה לעזור לחשוב ולתכנן.</p>
              {error ? (
                <p role="alert" className="rounded-2xl bg-clay-soft p-3 text-sm text-clay-ink">
                  {error}
                </p>
              ) : null}
            </Step>
          ) : null}
        </motion.div>
      </AnimatePresence>

      {step > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line/60 bg-paper/90 backdrop-blur">
          <div className="safe-bottom mx-auto flex max-w-xl items-center gap-3 px-5 py-3">
            <Button variant="ghost" onClick={() => go(-1)} aria-label="חזרה">
              <ArrowRight className="size-4" /> חזרה
            </Button>
            <div className="flex-1" />
            {error && step !== 8 ? <span className="text-sm text-clay-ink">{error}</span> : null}
            {step < 8 ? (
              <Button size="lg" onClick={() => go(1)}>
                {step >= 2 && step <= 7 ? "המשך" : "המשך"} <ArrowLeft className="size-4" />
              </Button>
            ) : (
              <Button size="lg" loading={pending} onClick={submit}>
                בניית התוכנית שלי
              </Button>
            )}
          </div>
        </div>
      ) : null}

      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing?.name ? `עריכת ${editing.name}` : "קטגוריה חדשה"}>
        {editing ? (
          <CategoryEditor
            cat={editing}
            onSave={(c) => {
              set("categories", s.categories.some((x) => x.key === c.key) ? s.categories.map((x) => (x.key === c.key ? c : x)) : [...s.categories, c]);
              setEditing(null);
            }}
          />
        ) : null}
      </Sheet>
    </main>
  );
}

function Step({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section>
      <h1 className="text-[28px] font-bold leading-tight tracking-tight">{title}</h1>
      {subtitle ? <p className="mt-2 text-[16px] leading-relaxed text-ink-3">{subtitle}</p> : null}
      <div className="mt-8 space-y-6">{children}</div>
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-ink-3">{title}</h2>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function AssetRow({ k, label, s, set, hint }: { k: string; label: string; s: State; set: <K extends keyof State>(k: K, v: State[K]) => void; hint?: string }) {
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={`asset-${k}`} className="min-w-0 flex-1 text-[15px] text-ink-2">
        {label}
        {hint ? <span className="block text-xs text-ink-3">{hint}</span> : null}
      </label>
      <div className="w-40 shrink-0">
        <AmountInput id={`asset-${k}`} value={s.assets[k] ?? ""} onChange={(v) => set("assets", { ...s.assets, [k]: v })} />
      </div>
    </div>
  );
}

function Summary({ label, value, tone }: { label: string; value: string; tone?: boolean }) {
  const n = Number(value);
  return (
    <div className="flex items-center justify-between rounded-2xl bg-cream/70 px-4 py-3">
      <span className="text-[15px] text-ink-2">{label}</span>
      <span className={cn("num text-xl font-bold", tone && n < 0 && "text-clay-ink")}>{formatMoney(value, "ILS", { decimals: 0 })}</span>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4">
      <span className="text-ink-3">{label}</span>
      <span className="truncate text-end font-medium">{value}</span>
    </div>
  );
}

function CategoryEditor({ cat, onSave }: { cat: Cat; onSave: (c: Cat) => void }) {
  const [c, setC] = useState(cat);
  return (
    <div className="space-y-5">
      <div className="flex justify-center">
        <CategoryBadge icon={c.icon} color={c.color} size="lg" />
      </div>
      <Field label="שם" htmlFor="cat-name">
        <Input id="cat-name" value={c.name} maxLength={40} onChange={(e) => setC({ ...c, name: e.target.value })} />
      </Field>
      <Field label="אייקון">
        <div className="grid grid-cols-7 gap-2">
          {CATEGORY_ICONS.map((i) => (
            <button key={i} type="button" aria-label={i} aria-pressed={c.icon === i} onClick={() => setC({ ...c, icon: i })} className={cn("flex aspect-square items-center justify-center rounded-xl", c.icon === i ? "bg-ink text-white" : "bg-white text-ink-2 hover:bg-mist")}>
              <Icon name={i} className="size-5" />
            </button>
          ))}
        </div>
      </Field>
      <Field label="צבע">
        <div className="flex flex-wrap gap-2">
          {CATEGORY_COLORS.map((col) => (
            <button key={col} type="button" aria-label={col} aria-pressed={c.color === col} onClick={() => setC({ ...c, color: col })} className={cn("size-9 rounded-full ring-offset-2 ring-offset-paper", c.color === col && "ring-2 ring-ink")} style={{ background: col }} />
          ))}
        </div>
      </Field>
      <Field label="תקציב חודשי (לא חובה)" htmlFor="cat-budget">
        <AmountInput id="cat-budget" value={c.budget} onChange={(v) => setC({ ...c, budget: v })} />
      </Field>
      <Field label="תתי-קטגוריות (מופרדות בפסיק)" htmlFor="cat-subs" hint="למשל: וולט, מסעדות, בתי קפה">
        <Input id="cat-subs" value={c.subcategories} onChange={(e) => setC({ ...c, subcategories: e.target.value })} />
      </Field>
      <div className="flex items-center justify-between">
        <span className="text-[15px]">הוצאה הכרחית</span>
        <Toggle checked={c.isEssential} onChange={(v) => setC({ ...c, isEssential: v })} label="הוצאה הכרחית" />
      </div>
      <Button className="w-full" size="lg" disabled={!c.name.trim()} onClick={() => onSave({ ...c, name: c.name.trim(), enabled: true })}>
        שמירה
      </Button>
    </div>
  );
}
