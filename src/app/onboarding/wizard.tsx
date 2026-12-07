"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Sprout } from "lucide-react";
import { useState, useTransition } from "react";
import { submitOnboarding } from "@/app/actions";
import { Icon } from "@/components/ui/icon";
import { AmountInput, Chip } from "@/components/ui/inputs";
import { Button, Field, Input, Progress } from "@/components/ui/primitives";
import { DEFAULT_CATEGORIES } from "@/lib/domain/defaults";

/**
 * Short onboarding: 3 quick screens, everything optional except a name.
 * Details (categories, budgets, personality) get sensible defaults and can
 * be refined later in Settings / the plan page.
 */

const GOALS = [
  { key: "emergency", name: "קרן חירום", icon: "shield", amount: "30000", horizon: "1y" as const, priority: "high" as const },
  { key: "travel", name: "חופשה בחו״ל", icon: "plane", amount: "12000", horizon: "1y" as const, priority: "medium" as const },
  { key: "apartment", name: "הון עצמי לדירה", icon: "home", amount: "400000", horizon: "5y" as const, priority: "high" as const },
  { key: "car", name: "רכב", icon: "car", amount: "80000", horizon: "3y" as const, priority: "medium" as const },
  { key: "independence", name: "עצמאות כלכלית", icon: "mountain", amount: "2000000", horizon: "10y" as const, priority: "medium" as const },
  { key: "debt", name: "סגירת חובות", icon: "landmark", amount: "20000", horizon: "1y" as const, priority: "high" as const },
];

export function OnboardingWizard() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [gender, setGender] = useState<"f" | "m" | "neutral">("neutral");
  const [income, setIncome] = useState("");
  const [expenses, setExpenses] = useState("");
  const [checking, setChecking] = useState("");
  const [savings, setSavings] = useState("");
  const [goals, setGoals] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      const res = await submitOnboarding({
        displayName: name.trim() || "חבר/ה",
        grammaticalGender: gender,
        income: { salary: income || null, isVariable: false, expectedChange: "same" },
        // One rough total is enough to start; it is filed as "other" and refined later.
        expenses: expenses ? { other: expenses } : {},
        categories: DEFAULT_CATEGORIES.map((c) => ({ name: c.name, icon: c.icon, color: c.color, kind: c.kind, isEssential: c.isEssential, subcategories: [] })),
        assets: { checking: checking || null, savings: savings || null },
        goals: GOALS.filter((g) => goals.includes(g.key)).map((g) => ({ name: g.name, icon: g.icon, targetAmount: g.amount, horizon: g.horizon, priority: g.priority })),
        personality: {},
      });
      if (res && !res.ok) setError(res.error);
    });

  const next = () => {
    if (step === 1 && !name.trim()) return setError("איך לקרוא לך?");
    setError(null);
    setStep((s) => s + 1);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-32 pt-6">
      {step > 0 ? (
        <header className="mb-8">
          <p className="mb-2 text-sm text-ink-3">שלב {step} מתוך 3</p>
          <Progress value={step / 3} label="התקדמות" />
        </header>
      ) : null}

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: 0.2 }} className="flex-1">
          {step === 0 ? (
            <div className="flex min-h-[75dvh] flex-col items-center justify-center text-center">
              <div className="mb-8 flex size-24 items-center justify-center rounded-[32px] bg-cream text-green shadow-soft">
                <Sprout className="size-12" strokeWidth={1.6} />
              </div>
              <h1 className="text-[32px] font-bold leading-tight tracking-tight">ברוכים הבאים לעץ נדיב</h1>
              <p className="mt-4 text-[17px] leading-relaxed text-ink-2">3 שאלות קצרות ומתחילים. כל השאר אפשר להשלים אחר כך.</p>
              <Button size="lg" className="mt-10 w-full max-w-xs" onClick={() => setStep(1)}>
                בואו נתחיל
              </Button>
            </div>
          ) : null}

          {step === 1 ? (
            <section className="space-y-6">
              <h1 className="text-[28px] font-bold tracking-tight">נעים להכיר</h1>
              <Field label="איך לקרוא לך?" htmlFor="name">
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="שם פרטי" autoFocus maxLength={40} />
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
                    <Chip key={v} selected={gender === v} onClick={() => setGender(v)}>
                      {l}
                    </Chip>
                  ))}
                </div>
              </Field>
            </section>
          ) : null}

          {step === 2 ? (
            <section className="space-y-5">
              <div>
                <h1 className="text-[28px] font-bold tracking-tight">הכסף שלך, בערך</h1>
                <p className="mt-2 text-[15px] text-ink-3">סכומים משוערים מספיקים. אפשר להשאיר ריק.</p>
              </div>
              <Field label="הכנסה חודשית נטו" htmlFor="income">
                <AmountInput id="income" value={income} onChange={setIncome} />
              </Field>
              <Field label="הוצאות בחודש, בערך" htmlFor="expenses">
                <AmountInput id="expenses" value={expenses} onChange={setExpenses} />
              </Field>
              <Field label="יתרה בעו״ש היום" htmlFor="checking">
                <AmountInput id="checking" value={checking} onChange={setChecking} />
              </Field>
              <Field label="חסכונות" htmlFor="savings">
                <AmountInput id="savings" value={savings} onChange={setSavings} />
              </Field>
            </section>
          ) : null}

          {step === 3 ? (
            <section className="space-y-5">
              <div>
                <h1 className="text-[28px] font-bold tracking-tight">על מה חולמים?</h1>
                <p className="mt-2 text-[15px] text-ink-3">אפשר לבחור כמה, או לדלג. הסכומים ניתנים לשינוי אחר כך.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {GOALS.map((g) => (
                  <Chip key={g.key} selected={goals.includes(g.key)} onClick={() => setGoals(goals.includes(g.key) ? goals.filter((x) => x !== g.key) : [...goals, g.key])}>
                    <Icon name={g.icon} className="size-4" />
                    {g.name}
                  </Chip>
                ))}
              </div>
              {error ? (
                <p role="alert" className="rounded-2xl bg-clay-soft p-3 text-sm text-clay-ink">
                  {error}
                </p>
              ) : null}
            </section>
          ) : null}
        </motion.div>
      </AnimatePresence>

      {step > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line/60 bg-paper/90 backdrop-blur">
          <div className="safe-bottom mx-auto flex max-w-md items-center gap-3 px-5 py-3">
            <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
              <ArrowRight className="size-4" /> חזרה
            </Button>
            <div className="flex-1" />
            {error && step !== 3 ? <span className="text-sm text-clay-ink">{error}</span> : null}
            {step < 3 ? (
              <Button size="lg" onClick={next}>
                המשך <ArrowLeft className="size-4" />
              </Button>
            ) : (
              <Button size="lg" loading={pending} onClick={submit}>
                יאללה, מתחילים
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </main>
  );
}
