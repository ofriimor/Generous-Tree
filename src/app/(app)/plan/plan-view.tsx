"use client";

import { motion } from "framer-motion";
import { ArrowLeft, RefreshCw, ShieldCheck, Sprout, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { regenerateMyPlan } from "@/app/actions";
import { Money, Pct, useToast } from "@/components/ui/feedback";
import { Badge, Button, Card, EmptyState, Progress, SectionTitle } from "@/components/ui/primitives";
import { FEASIBILITY_LABELS, type Feasibility } from "@/lib/domain/goals";
import type { PlanResult } from "@/lib/domain/plan";

export function PlanView({ name, plan, generatedAt, balances }: { name: string; plan: PlanResult | null; generatedAt: string | null; balances: Parameters<typeof regenerateMyPlan>[0] }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const regen = () =>
    start(async () => {
      const r = await regenerateMyPlan(balances);
      if (r.ok) {
        toast("התוכנית עודכנה לפי הנתונים העדכניים");
        router.refresh();
      }
    });
  if (!plan)
    return (
      <Card>
        <EmptyState icon={<Sprout className="size-7" />} title="עוד אין תוכנית" body="אפשר לבנות תוכנית מהנתונים הנוכחיים שלך." action={<Button loading={pending} onClick={regen}>בניית תוכנית</Button>} />
      </Card>
    );
  const ef = plan.emergencyFund;
  return (
    <div className="space-y-5">
      <motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="pt-2 lg:pt-0">
        <Badge tone="green">התוכנית הפיננסית שלך</Badge>
        <h1 className="mt-3 text-[28px] font-bold leading-tight tracking-tight lg:text-[32px]">{name}, הנה התמונה המלאה</h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-3">
          כל מספר כאן מחושב מהנתונים שלך, עם הסבר איך הגענו אליו. אפשר לשנות כל דבר בכל רגע.
          {generatedAt ? ` עודכן ${new Date(generatedAt).toLocaleDateString("he-IL")}.` : ""}
        </p>
      </motion.header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[plan.netWorth, plan.monthlyIncome, plan.monthlyExpenses, plan.disposable].map((l) => (
          <div key={l.label} className="card p-4 sm:p-5">
            <p className="text-[13px] text-ink-3">{l.label}</p>
            <Money value={l.value} decimals={0} className="mt-1 text-[22px] font-bold" tone={l === plan.disposable ? "auto" : undefined} />
            <p className="mt-1 text-xs leading-relaxed text-ink-3">{l.explanation}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="bg-cream">
          <SectionTitle title="קצב החיסכון" />
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-ink-2">היום</p>
              <Pct value={plan.savingsRate.value} className="text-[28px] font-bold" />
              <p className="text-xs text-ink-3">{plan.savingsRate.explanation}</p>
            </div>
            <div>
              <p className="text-sm text-ink-2">מומלץ בשבילך</p>
              <Pct value={plan.recommendedSavingsRate.value} className="text-[28px] font-bold text-green-ink" />
              <p className="text-xs text-ink-3">
                <Money value={plan.recommendedMonthlySavings.value} decimals={0} /> בחודש. {plan.recommendedSavingsRate.explanation}
              </p>
            </div>
          </div>
        </Card>
        <Card>
          <SectionTitle title="קרן חירום" />
          <div className="flex items-baseline justify-between">
            <Money value={ef.current} decimals={0} className="text-[28px] font-bold" />
            <span className="text-sm text-ink-3">
              יעד: <Money value={ef.target} decimals={0} />
            </span>
          </div>
          <Progress className="mt-3 h-2.5" value={Number(ef.target) ? Number(ef.current) / Number(ef.target) : 0} label="קרן חירום" />
          <p className="mt-3 flex items-start gap-2 text-sm text-ink-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-green" /> {ef.explanation}
          </p>
        </Card>
      </div>

      <Card>
        <SectionTitle title="איך לחלק את החיסכון החודשי" subtitle="לפי סדר העדיפויות שלך: קודם ביטחון, אחר כך יעדים" />
        {plan.allocations.length ? (
          <ul className="divide-y divide-line/70">
            {plan.allocations.map((a, i) => (
              <li key={`${a.label}-${i}`} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="font-medium">{a.label}</p>
                  <p className="text-[13px] text-ink-3">{a.explanation}</p>
                </div>
                <Money value={a.amount} decimals={0} className="shrink-0 text-lg font-semibold" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">כרגע ההוצאות לא משאירות מקום לחיסכון. נתחיל מהתקציב למטה.</p>
        )}
      </Card>

      {plan.goals.length ? (
        <Card>
          <SectionTitle title="היעדים שלך — האם זה אפשרי?" />
          <ul className="space-y-3">
            {plan.goals.map((g) => (
              <li key={g.goalId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
                <span className="font-medium">{g.name}</span>
                <span className="flex items-center gap-2 text-sm text-ink-2">
                  נדרש <Money value={g.requiredMonthly} decimals={0} /> בחודש
                  <Badge tone={g.feasibility === "on_track" ? "green" : "clay"}>{FEASIBILITY_LABELS[g.feasibility as Feasibility] ?? g.feasibility}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle title="המלצות תקציב" />
          <ul className="space-y-3">
            {plan.budgets.map((b) => (
              <li key={b.key}>
                <div className="flex items-center justify-between gap-2 text-[15px]">
                  <span>{b.label}</span>
                  <span>
                    {b.current !== b.recommended ? (
                      <>
                        <Money value={b.current} decimals={0} className="text-ink-3 line-through" /> → <Money value={b.recommended} decimals={0} className="font-semibold text-green-ink" />
                      </>
                    ) : (
                      <Money value={b.current} decimals={0} className="font-semibold" />
                    )}
                  </span>
                </div>
                <p className="text-xs text-ink-3">{b.explanation}</p>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-5">
          {plan.risks.length ? (
            <Card>
              <SectionTitle title="נקודות לתשומת לב" />
              <ul className="space-y-3">
                {plan.risks.map((r) => (
                  <li key={r.title} className="flex gap-3">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-clay-ink" />
                    <div>
                      <p className="font-medium">{r.title}</p>
                      <p className="text-sm text-ink-3">{r.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card className="bg-green-soft">
            <SectionTitle title="הצעדים הבאים" />
            <ol className="list-inside list-decimal space-y-2 text-[15px] text-ink-2">
              {plan.nextSteps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link href="/" className="inline-flex h-12 items-center gap-2 rounded-2xl bg-green px-5 font-medium text-white hover:bg-green-ink">
          למסך הבית <ArrowLeft className="size-4" />
        </Link>
        <Button variant="secondary" size="lg" loading={pending} onClick={regen}>
          <RefreshCw className="size-4" /> עדכון התוכנית לפי הנתונים העדכניים
        </Button>
      </div>
      <p className="text-xs text-ink-3">עץ נדיב אינו יועץ פיננסי מורשה. התוכנית היא כלי לחשיבה ולתכנון ואינה ייעוץ השקעות.</p>
    </div>
  );
}
