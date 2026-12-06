"use client";

import { ChevronLeft, Eye, EyeOff, Info, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { InsightCard } from "@/components/finance/insight-card";
import { TrendChart } from "@/components/finance/charts";
import { TransactionList } from "@/components/finance/transactions";
import { useShell } from "@/components/shell/app-shell";
import { Delta, Money, Pct, usePrivacy } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icon";
import { Badge, Button, Card, Progress, Segmented, SectionTitle, Tip } from "@/components/ui/primitives";
import { FEASIBILITY_LABELS, type Feasibility } from "@/lib/domain/goals";
import { hebrewDate } from "@/lib/domain/periods";
import type { InsightView, TxView } from "@/lib/view-types";

type Range = "1m" | "3m" | "6m" | "1y" | "all";

export function HomeView(props: {
  greeting: string;
  name: string;
  demo: boolean;
  netWorth: { total: string; checking: string; savings: string; investments: string; restricted: string; liabilities: string; change: string };
  usesCost: boolean;
  series: Record<Range, { date: string; label: string; value: number }[]>;
  month: { income: string; expenses: string; saved: string; savingsRate: string | null; budgetRemaining: string | null; budgetTotal: string; projectedEnd: string | null; projectedSpending: string; expectedIncome: string; dayOfMonth: number };
  goals: { id: string; name: string; icon: string; target: string; current: string; remaining: string; progress: number; expectedCompletion: string | null; requiredMonthly: string; feasibility: Feasibility }[];
  insight: InsightView | null;
  recent: TxView[];
  drafts: TxView[];
  hasData: boolean;
}) {
  const { hidden, toggle } = usePrivacy();
  const { openQuickAdd } = useShell();
  const [range, setRange] = useState<Range>("6m");
  const nw = props.netWorth;

  return (
    <div className="space-y-5 lg:space-y-6">
      <header className="pt-2 lg:pt-0">
        <p className="text-[15px] text-ink-3">{props.greeting}</p>
        <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">היי {props.name}, איזה כיף שחזרת</h1>
      </header>

      {props.drafts.length ? (
        <Card className="border border-sun/40 bg-cream-2 py-4">
          <p className="mb-1 text-sm font-semibold">
            {props.drafts.length === 1 ? "פעולה אחת מחכה לאישור שלך" : `${props.drafts.length} פעולות מחכות לאישור שלך`}
          </p>
          <TransactionList items={props.drafts} />
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-5 lg:gap-6">
        {/* Main financial card */}
        <section className="relative overflow-hidden rounded-[28px] bg-cream p-6 lg:col-span-3 lg:p-7" aria-labelledby="nw-title">
          <div className="pointer-events-none absolute -end-16 -top-20 size-56 rounded-full bg-[#efe2a6]/60" aria-hidden />
          <div className="relative">
            <div className="flex items-center justify-between">
              <h2 id="nw-title" className="flex items-center gap-2 text-[15px] font-medium text-ink-2">
                השווי הנקי שלך <Tip text="כל מה שיש לך (עו״ש, חסכונות, השקעות, פנסיה) פחות מה שאת/ה חייב/ת (אשראי, הלוואות)." />
              </h2>
              <button type="button" onClick={toggle} className="flex size-9 items-center justify-center rounded-full bg-white/60 text-ink-2 hover:bg-white" aria-label={hidden ? "הצגת סכומים" : "הסתרת סכומים"} aria-pressed={hidden}>
                {hidden ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
              </button>
            </div>
            <Money value={nw.total} decimals={0} className="mt-2 text-[44px] font-bold leading-none tracking-tight lg:text-[52px]" />
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Delta value={nw.change} />
              <span className="text-ink-3">מתחילת החודש</span>
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
              {[
                ["זמין בעו״ש", nw.checking],
                ["חסכונות", nw.savings],
                ["השקעות", nw.investments],
                ["התחייבויות", nw.liabilities],
              ].map(([l, v]) => (
                <div key={l}>
                  <dt className="text-[13px] text-ink-3">{l}</dt>
                  <dd>
                    <Money value={l === "התחייבויות" && Number(v) > 0 ? `-${v}` : v!} decimals={0} className="text-lg font-semibold" />
                  </dd>
                </div>
              ))}
            </dl>
            {Number(nw.restricted) > 0 ? (
              <p className="mt-4 text-[13px] text-ink-3">
                כולל <Money value={nw.restricted} decimals={0} /> בחיסכון ארוך טווח (פנסיה / השתלמות)
              </p>
            ) : null}
          </div>
        </section>

        {/* Month overview */}
        <Card className="lg:col-span-2">
          <SectionTitle title="החודש במספרים" subtitle={`עד ${props.month.dayOfMonth} בחודש`} />
          <div className="space-y-3">
            <Row label="נכנס" value={<Money value={props.month.income} decimals={0} className="font-semibold text-green-ink" />} />
            <Row label="יצא" value={<Money value={props.month.expenses} decimals={0} className="font-semibold" />} />
            <Row label="נשאר / נחסך" value={<Money value={props.month.saved} decimals={0} className="font-semibold" tone="auto" />} />
            <Row label="שיעור חיסכון" value={<Pct value={props.month.savingsRate} className="font-semibold" />} />
            {props.month.budgetRemaining ? (
              <Row label="נשאר בתקציב" value={<Money value={props.month.budgetRemaining} decimals={0} className="font-semibold" tone="auto" />} />
            ) : null}
          </div>
          {props.month.projectedEnd ? (
            <div className="mt-4 rounded-2xl bg-blue-soft p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-sm text-blue-ink">
                  <Badge tone="blue">תחזית</Badge> יתרת עו״ש צפויה בסוף החודש
                </span>
                <Money value={props.month.projectedEnd} decimals={0} className="font-semibold" />
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-3">
                לפי קצב ההוצאות היומי של 3 החודשים האחרונים (עוד כ-<Money value={props.month.projectedSpending} decimals={0} />) וההכנסה שעוד צפויה להיכנס.
              </p>
            </div>
          ) : null}
        </Card>
      </div>

      {/* Insight */}
      {props.insight ? (
        <div>
          <h2 className="mb-3 text-lg font-semibold tracking-tight">תובנה בשבילך</h2>
          <InsightCard insight={props.insight} compact />
        </div>
      ) : null}

      {/* Net worth chart */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">ההתקדמות שלך</h2>
          <Segmented
            label="טווח זמן"
            size="sm"
            value={range}
            onChange={setRange}
            options={[
              { value: "1m", label: "חודש" },
              { value: "3m", label: "3 חודשים" },
              { value: "6m", label: "6 חודשים" },
              { value: "1y", label: "שנה" },
              { value: "all", label: "הכל" },
            ]}
          />
        </div>
        <TrendChart data={props.series[range]} name="שווי נקי" />
        {props.usesCost ? (
          <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-3">
            <Info className="mt-0.5 size-3.5 shrink-0" /> חלק מההשקעות מוצגות לפי עלות הרכישה, כי אין כרגע נתוני מחיר היסטוריים עבורן.
          </p>
        ) : null}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2 lg:gap-6">
        {/* Goals */}
        <Card>
          <SectionTitle
            title="העתיד שאני בונה"
            action={
              <Link href="/goals" className="flex items-center text-sm font-medium text-green-ink">
                כל היעדים <ChevronLeft className="size-4" />
              </Link>
            }
          />
          {props.goals.length ? (
            <ul className="space-y-5">
              {props.goals.map((g) => (
                <li key={g.id}>
                  <Link href="/goals" className="block">
                    <div className="flex items-center gap-3">
                      <span className="flex size-10 items-center justify-center rounded-2xl bg-cream text-green">
                        <Icon name={g.icon} className="size-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate font-medium">{g.name}</p>
                          <span className="num text-sm font-semibold">{Math.round(g.progress * 100)}%</span>
                        </div>
                        <p className="text-[13px] text-ink-3">
                          <Money value={g.current} decimals={0} /> מתוך <Money value={g.target} decimals={0} />
                        </p>
                      </div>
                    </div>
                    <Progress className="mt-3" value={g.progress} label={`התקדמות ב${g.name}`} />
                    <p className="mt-2 text-[13px] text-ink-3">
                      {g.feasibility === "achieved"
                        ? "היעד הושג"
                        : g.expectedCompletion
                          ? `צפוי להגיע ליעד ב${hebrewDate(g.expectedCompletion, true).replace(/^\d+ ב/, "")}`
                          : "עוד לא הוגדרה הפקדה חודשית"}
                      {g.feasibility !== "achieved" ? (
                        <>
                          {" · "}נדרש <Money value={g.requiredMonthly} decimals={0} /> בחודש · {FEASIBILITY_LABELS[g.feasibility]}
                        </>
                      ) : null}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-6 text-center">
              <p className="text-sm text-ink-3">עוד אין יעדים. יעד אחד קטן זה התחלה מצוינת.</p>
              <Link href="/goals" className="mt-3 inline-block text-sm font-medium text-green-ink">
                יצירת יעד
              </Link>
            </div>
          )}
        </Card>

        {/* Recent transactions */}
        <Card>
          <SectionTitle
            title="פעולות אחרונות"
            action={
              <Link href="/money?tab=transactions" className="flex items-center text-sm font-medium text-green-ink">
                הכל <ChevronLeft className="size-4" />
              </Link>
            }
          />
          {props.recent.length ? (
            <TransactionList items={props.recent} />
          ) : (
            <div className="py-6 text-center">
              <p className="text-sm text-ink-3">עוד אין פעולות. אפשר להוסיף ידנית, לייבא קובץ או לחבר את Apple Pay.</p>
              <Button className="mt-4" onClick={() => openQuickAdd()}>
                <Plus className="size-4" /> הוספת פעולה
              </Button>
            </div>
          )}
        </Card>
      </div>
      {props.demo ? <p className="text-center text-xs text-ink-3">מצב הדגמה: כל הנתונים במסך הם נתונים סינתטיים לצורך הדגמה בלבד.</p> : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-line/60 pb-3 text-[15px] last:border-0 last:pb-0">
      <span className="text-ink-2">{label}</span>
      {value}
    </div>
  );
}
