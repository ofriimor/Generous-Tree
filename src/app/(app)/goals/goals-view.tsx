"use client";

import { motion } from "framer-motion";
import { Pencil, Plus, Sprout, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { removeGoal, saveGoal } from "@/app/actions";
import { ScenarioChart, type ScenarioPoint } from "@/components/finance/charts";
import { Money, Sheet, useToast } from "@/components/ui/feedback";
import { Icon } from "@/components/ui/icon";
import { AmountInput, Chip, Toggle } from "@/components/ui/inputs";
import { Badge, Button, Card, EmptyState, Field, Input, Progress, SectionTitle, Tip, cn } from "@/components/ui/primitives";
import { FEASIBILITY_LABELS, HORIZON_LABELS, monthWhenReached, scenarioSet, type Feasibility } from "@/lib/domain/goals";
import { addMonths, MONTHS_FULL } from "@/lib/domain/periods";
import type { GoalHorizon, GoalPriority } from "@/lib/domain/types";
import { formatMoney } from "@/lib/money";

interface GoalRow {
  id: string;
  name: string;
  icon: string;
  horizon: GoalHorizon;
  priority: GoalPriority;
  status: "active" | "achieved" | "paused";
  targetDate: string;
  targetAmount: string;
  target: string;
  current: string;
  remaining: string;
  progress: number;
  monthsLeft: number;
  required: string;
  planned: string;
  gap: string;
  expectedCompletion: string | null;
  feasibility: Feasibility;
  inflationAdjusted: boolean;
  linkedAccountIds: string[];
  suggested: string;
}

const GOAL_ICONS = ["shield", "plane", "home", "mountain", "car", "graduation-cap", "rocket", "piggy-bank", "leaf", "landmark", "gift", "baby", "target", "flag"];
const monthYear = (d: string) => `${MONTHS_FULL[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const tone = (f: Feasibility) => (f === "achieved" || f === "on_track" ? "green" : f === "tight" ? "cream" : f === "at_risk" ? "clay" : "neutral") as "green" | "cream" | "clay" | "neutral";

export function GoalsView(p: {
  today: string;
  goals: GoalRow[];
  plan: { capacity: string; required: string; shortfall: string; conflicts: string[] };
  accounts: { id: string; name: string }[];
  sim: { income: string; expenses: string; cash: string; investments: string; basedOn: string };
}) {
  const [editing, setEditing] = useState<GoalRow | "new" | null>(null);
  const active = p.goals.filter((g) => g.status !== "paused");
  const byHorizon = (["6m", "1y", "3y", "5y", "10y", "custom"] as GoalHorizon[]).map((h) => ({ h, goals: active.filter((g) => g.horizon === h) })).filter((x) => x.goals.length);

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3 pt-2 lg:pt-0">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">העתיד שאני בונה</h1>
          <p className="mt-1 text-[15px] text-ink-3">יעדים לחצי שנה, שנה, 3, 5 ו-10 שנים — או לכל תאריך שתבחרו.</p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <Plus className="size-4" /> יעד חדש
        </Button>
      </header>

      {p.goals.length ? (
        <>
          <Card className="bg-cream">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm text-ink-2">
                  נשאר לחסוך בכל חודש <Tip text="ממוצע ההכנסות פחות ההוצאות בשלושת החודשים האחרונים." />
                </p>
                <Money value={p.plan.capacity} decimals={0} className="text-[28px] font-bold" tone="auto" />
              </div>
              <div>
                <p className="text-sm text-ink-2">נדרש לכל היעדים בזמן</p>
                <Money value={p.plan.required} decimals={0} className="text-[28px] font-bold" />
              </div>
              <div>
                <p className="text-sm text-ink-2">{Number(p.plan.shortfall) > 0 ? "חסר בחודש" : "מצב"}</p>
                {Number(p.plan.shortfall) > 0 ? <Money value={p.plan.shortfall} decimals={0} className="text-[28px] font-bold text-clay-ink" /> : <p className="text-[22px] font-bold text-green-ink">הכול מסתדר</p>}
              </div>
            </div>
            {p.plan.conflicts.map((c) => (
              <p key={c} className="mt-4 flex items-start gap-2 rounded-2xl bg-white/70 p-3 text-sm text-ink-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-clay-ink" /> {c} הסדר המומלץ: לפי עדיפות, ואז לפי מועד היעד.
              </p>
            ))}
          </Card>

          <GrowthTimeline goals={active} today={p.today} />

          {byHorizon.map(({ h, goals }) => (
            <section key={h}>
              <h2 className="mb-3 text-sm font-semibold text-ink-3">{HORIZON_LABELS[h]}</h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {goals.map((g) => (
                  <GoalCard key={g.id} g={g} onEdit={() => setEditing(g)} />
                ))}
              </div>
            </section>
          ))}
          {p.goals.some((g) => g.status === "paused") ? (
            <section>
              <h2 className="mb-3 text-sm font-semibold text-ink-3">מושהים</h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {p.goals
                  .filter((g) => g.status === "paused")
                  .map((g) => (
                    <GoalCard key={g.id} g={g} onEdit={() => setEditing(g)} />
                  ))}
              </div>
            </section>
          ) : null}
        </>
      ) : (
        <Card>
          <EmptyState icon={<Sprout className="size-7" />} title="כל עץ מתחיל בזרע" body="יעד ברור הופך חיסכון ממשהו מופשט לצעדים קטנים. מה הדבר הראשון שהיית רוצה להגשים?" action={<Button onClick={() => setEditing("new")}>יצירת יעד</Button>} />
        </Card>
      )}

      <Simulator sim={p.sim} goals={active} />

      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "יעד חדש" : editing ? `עריכת ${editing.name}` : ""}>
        {editing ? <GoalEditor key={editing === "new" ? "new" : editing.id} goal={editing === "new" ? null : editing} accounts={p.accounts} today={p.today} onDone={() => setEditing(null)} /> : null}
      </Sheet>
    </div>
  );
}

function GoalCard({ g, onEdit }: { g: GoalRow; onEdit: () => void }) {
  return (
    <Card className="relative">
      <div className="flex items-start gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-cream text-green">
          <Icon name={g.icon} className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold leading-tight">{g.name}</h3>
              <p className="text-[13px] text-ink-3">
                עד {monthYear(g.targetDate)} · עדיפות {({ high: "גבוהה", medium: "בינונית", low: "נמוכה" } as const)[g.priority]}
              </p>
            </div>
            <button type="button" onClick={onEdit} className="inline-flex size-9 items-center justify-center rounded-xl text-ink-3 hover:bg-mist" aria-label={`עריכת ${g.name}`}>
              <Pencil className="size-4" />
            </button>
          </div>
        </div>
      </div>
      <div className="mt-5 flex items-baseline justify-between">
        <Money value={g.current} decimals={0} className="text-2xl font-bold" />
        <span className="text-sm text-ink-3">
          מתוך <Money value={g.target} decimals={0} />
          {g.inflationAdjusted ? " (מתואם אינפלציה)" : ""}
        </span>
      </div>
      <Progress className="mt-2 h-2.5" value={g.progress} label={`התקדמות ${g.name}`} />
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <Mini label="נדרש בחודש" value={<Money value={g.required} decimals={0} />} />
        <Mini label="מתוכנן בחודש" value={<Money value={g.planned} decimals={0} />} />
        <Mini label="נשאר" value={<Money value={g.remaining} decimals={0} />} />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={tone(g.feasibility)}>{FEASIBILITY_LABELS[g.feasibility]}</Badge>
        <span className="text-ink-3">
          {g.feasibility === "achieved" ? "כל הכבוד — היעד הושג." : g.expectedCompletion ? `בקצב הנוכחי: ${monthYear(g.expectedCompletion)}` : "הגדירו הפקדה חודשית כדי לראות מתי תגיעו"}
        </span>
      </div>
      {Number(g.gap) > 0 && g.feasibility !== "achieved" ? (
        <p className="mt-3 text-[13px] leading-relaxed text-ink-2">
          תוספת של <Money value={g.gap} decimals={0} /> בחודש תביא אתכם ליעד בזמן. {Number(g.suggested) > 0 ? <>לפי סדר העדיפויות אפשר להקצות לו כרגע <Money value={g.suggested} decimals={0} />.</> : null}
        </p>
      ) : null}
    </Card>
  );
}

function Mini({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-paper px-2 py-2.5">
      <p className="text-[11.5px] text-ink-3">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold">{value}</p>
    </div>
  );
}

/** Subtle tree-growth timeline: each goal is a sprout that grows with its progress, ordered by date. */
function GrowthTimeline({ goals }: { goals: GoalRow[]; today: string }) {
  const sorted = [...goals].sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  if (!sorted.length) return null;
  return (
    <Card>
      <SectionTitle title="ציר הזמן שלך" subtitle="כל נבט גדל ככל שמתקרבים ליעד" />
      <div className="scrollbar-none -mx-2 overflow-x-auto px-2">
        <ol className="relative flex min-w-max items-end gap-2 pb-1" aria-label="ציר זמן של היעדים">
          <div className="absolute inset-x-0 bottom-[46px] h-[3px] rounded-full bg-gradient-to-l from-green-soft via-green-soft to-cream" aria-hidden />
          <li className="relative flex w-16 flex-col items-center" aria-hidden>
            <span className="mb-2 size-3 rounded-full bg-green" />
            <span className="mt-6 text-xs font-medium text-ink-3">היום</span>
          </li>
          {sorted.map((g, i) => {
            const h = 22 + g.progress * 58;
            return (
              <li key={g.id} className="relative flex w-28 flex-col items-center text-center" aria-label={`${g.name}: ${Math.round(g.progress * 100)}% עד ${monthYear(g.targetDate)}`}>
                <svg width="40" height={h + 14} viewBox={`0 0 40 ${h + 14}`} aria-hidden className="overflow-visible">
                  <motion.line x1="20" x2="20" y2={h + 14} stroke="#2B4F2B" strokeWidth="2.5" strokeLinecap="round" initial={{ y1: h + 14 }} animate={{ y1: 16 }} transition={{ duration: 0.9, delay: i * 0.08, ease: [0.32, 0.72, 0, 1] }} />
                  <motion.ellipse cx="13" cy="18" rx={4 + g.progress * 6} ry={2.5 + g.progress * 3.5} fill="#437742" transform="rotate(-30 13 18)" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.5 + i * 0.08 }} />
                  <motion.ellipse cx="27" cy="13" rx={4 + g.progress * 7} ry={2.5 + g.progress * 4} fill={g.progress >= 1 ? "#E2B84F" : "#437742"} transform="rotate(25 27 13)" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.6 + i * 0.08 }} />
                </svg>
                <span className="mt-1 size-2.5 rounded-full bg-white ring-2 ring-green" />
                <span className="mt-2 line-clamp-1 text-[13px] font-medium">{g.name}</span>
                <span className="text-[11.5px] text-ink-3">
                  {monthYear(g.targetDate)} · <span className="num">{Math.round(g.progress * 100)}%</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </Card>
  );
}

function GoalEditor({ goal, accounts, today, onDone }: { goal: GoalRow | null; accounts: { id: string; name: string }[]; today: string; onDone: () => void }) {
  const [name, setName] = useState(goal?.name ?? "");
  const [icon, setIcon] = useState(goal?.icon ?? "target");
  const [target, setTarget] = useState(goal ? String(Math.round(Number(goal.targetAmount))) : "");
  const [horizon, setHorizon] = useState<GoalHorizon>(goal?.horizon ?? "1y");
  const [date, setDate] = useState(goal?.targetDate ?? addMonths(today, 12));
  const [priority, setPriority] = useState<GoalPriority>(goal?.priority ?? "medium");
  const [monthly, setMonthly] = useState(goal ? String(Math.round(Number(goal.planned))) : "");
  const [allocated, setAllocated] = useState(goal ? String(Math.round(Number(goal.current))) : "");
  const [linked, setLinked] = useState<string[]>(goal?.linkedAccountIds ?? []);
  const [inflation, setInflation] = useState(goal?.inflationAdjusted ?? false);
  const [status, setStatus] = useState(goal?.status ?? "active");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveGoal({ id: goal?.id, name, icon, targetAmount: target, horizon, targetDate: horizon === "custom" ? date : null, priority, monthlyContribution: monthly || "0", allocatedAmount: allocated || "0", linkedAccountIds: linked, inflationAdjusted: inflation, status });
      if (!res.ok) return setError(res.error);
      toast(goal ? "היעד עודכן" : "יעד חדש נוסף");
      router.refresh();
      onDone();
    });

  return (
    <div className="space-y-5">
      <Field label="שם היעד" htmlFor="g-name">
        <Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="למשל: חופשה ביפן" autoFocus />
      </Field>
      <div className="grid grid-cols-7 gap-2">
        {GOAL_ICONS.map((i) => (
          <button key={i} type="button" aria-label={i} aria-pressed={icon === i} onClick={() => setIcon(i)} className={cn("flex aspect-square items-center justify-center rounded-xl", icon === i ? "bg-green text-white" : "bg-white text-ink-2 hover:bg-mist")}>
            <Icon name={i} className="size-5" />
          </button>
        ))}
      </div>
      <Field label="סכום היעד" htmlFor="g-target">
        <AmountInput id="g-target" value={target} onChange={setTarget} />
      </Field>
      <Field label="מתי">
        <div className="flex flex-wrap gap-2">
          {(["6m", "1y", "3y", "5y", "10y", "custom"] as GoalHorizon[]).map((h) => (
            <Chip key={h} selected={horizon === h} onClick={() => setHorizon(h)} className="min-h-10 px-3 py-1.5 text-sm">
              {HORIZON_LABELS[h]}
            </Chip>
          ))}
        </div>
        {horizon === "custom" ? <Input type="date" dir="ltr" className="mt-2" value={date} min={today} onChange={(e) => setDate(e.target.value)} aria-label="תאריך יעד" /> : null}
      </Field>
      <Field label="עדיפות">
        <div className="flex gap-2">
          {(["high", "medium", "low"] as GoalPriority[]).map((pr) => (
            <Chip key={pr} selected={priority === pr} onClick={() => setPriority(pr)} className="min-h-10 px-3 py-1.5 text-sm">
              {{ high: "גבוהה", medium: "בינונית", low: "נמוכה" }[pr]}
            </Chip>
          ))}
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="הפקדה חודשית" htmlFor="g-monthly">
          <AmountInput id="g-monthly" value={monthly} onChange={setMonthly} />
        </Field>
        <Field label="כבר נחסך ליעד" htmlFor="g-alloc" hint="כסף שמיועד ליעד הזה בלבד">
          <AmountInput id="g-alloc" value={allocated} onChange={setAllocated} />
        </Field>
      </div>
      {accounts.length ? (
        <Field label="חשבונות מקושרים">
          <div className="flex flex-wrap gap-2">
            {accounts.map((a) => (
              <Chip key={a.id} selected={linked.includes(a.id)} onClick={() => setLinked(linked.includes(a.id) ? linked.filter((x) => x !== a.id) : [...linked, a.id])} className="min-h-10 px-3 py-1.5 text-sm">
                {a.name}
              </Chip>
            ))}
          </div>
        </Field>
      ) : null}
      <div className="flex items-center justify-between rounded-2xl bg-white p-3">
        <span className="text-[15px]">
          תיאום לאינפלציה <span className="text-xs text-ink-3">(2.5% בשנה)</span>
        </span>
        <Toggle checked={inflation} onChange={setInflation} label="תיאום לאינפלציה" />
      </div>
      {goal ? (
        <div className="flex items-center justify-between rounded-2xl bg-white p-3">
          <span className="text-[15px]">השהיית היעד</span>
          <Toggle checked={status === "paused"} onChange={(v) => setStatus(v ? "paused" : "active")} label="השהיית היעד" />
        </div>
      ) : null}
      {error ? <p className="text-sm text-clay-ink">{error}</p> : null}
      <div className="flex gap-2">
        <Button size="lg" className="flex-1" loading={pending} disabled={!name.trim() || !target} onClick={save}>
          שמירה
        </Button>
        {goal ? (
          <Button
            size="lg"
            variant={confirmDelete ? "danger" : "secondary"}
            onClick={() =>
              confirmDelete
                ? start(async () => {
                    await removeGoal(goal.id);
                    router.refresh();
                    onDone();
                  })
                : setConfirmDelete(true)
            }
          >
            {confirmDelete ? "למחוק?" : "מחיקה"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Simulator({ sim, goals }: { sim: { income: string; expenses: string; cash: string; investments: string; basedOn: string }; goals: GoalRow[] }) {
  const [a, setA] = useState({
    years: 5,
    income: Number(sim.income),
    expenses: Number(sim.expenses),
    extra: 0,
    invest: 1000,
    ret: 5,
    inflation: 2.5,
    growth: 3,
    shock: 0,
  });
  const [goalId, setGoalId] = useState<string | null>(goals[0]?.id ?? null);
  const set = (k: keyof typeof a, v: number) => setA((s) => ({ ...s, [k]: v }));
  const sets = useMemo(
    () =>
      scenarioSet({
        months: a.years * 12,
        startingCash: Number(sim.cash),
        startingInvestments: Number(sim.investments),
        monthlyIncome: a.income,
        monthlyExpenses: a.expenses - a.extra,
        monthlyInvestment: a.invest,
        annualReturn: a.ret / 100,
        annualInflation: a.inflation / 100,
        annualSalaryGrowth: a.growth / 100,
        unexpectedExpense: a.shock,
        unexpectedMonth: a.shock ? 6 : 0,
      }),
    [a, sim.cash, sim.investments],
  );
  const step = Math.max(1, Math.round((a.years * 12) / 40));
  const data: ScenarioPoint[] = sets.baseline
    .filter((_, i) => i % step === 0 || i === sets.baseline.length - 1)
    .map((pt) => ({
      month: pt.month,
      label: pt.month === 0 ? "היום" : pt.month % 12 === 0 ? `שנה ${pt.month / 12}` : `ח׳ ${pt.month}`,
      baseline: pt.total.toNumber(),
      conservative: sets.conservative[pt.month]!.total.toNumber(),
      optimistic: sets.optimistic[pt.month]!.total.toNumber(),
      contributed: pt.contributed.toNumber(),
    }));
  const goal = goals.find((g) => g.id === goalId);
  // A goal is reached when new savings + what is already earmarked for it cover the target.
  const startTotal = Number(sim.cash) + Number(sim.investments);
  const goalLine = goal ? startTotal + Math.max(0, Number(goal.target) - Number(goal.current)) : null;
  const reach = goal && goalLine ? (["conservative", "baseline", "optimistic"] as const).map((k) => monthWhenReached(sets[k], goalLine)) : null;
  const final = sets.baseline[sets.baseline.length - 1]!;

  const slider = (k: keyof typeof a, label: string, min: number, max: number, stepV: number, fmt: (v: number) => string) => (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <label htmlFor={`sim-${k}`} className="text-ink-2">
          {label}
        </label>
        <span className="num font-semibold">{fmt(a[k])}</span>
      </div>
      <input id={`sim-${k}`} type="range" min={min} max={max} step={stepV} value={a[k]} onChange={(e) => set(k, Number(e.target.value))} className="w-full accent-[var(--color-green)]" />
    </div>
  );
  const ils = (v: number) => formatMoney(v, "ILS", { decimals: 0 });

  return (
    <Card>
      <SectionTitle title="סימולטור: מה יקרה אם…" subtitle={`נקודת המוצא: ${sim.basedOn}. כל ההנחות גלויות וניתנות לשינוי.`} />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          {slider("income", "הכנסה חודשית", 0, Math.max(60000, a.income * 2), 500, ils)}
          {slider("expenses", "הוצאות חודשיות", 0, Math.max(60000, a.expenses * 2), 250, ils)}
          {slider("extra", "חיסכון נוסף בחודש", 0, 10000, 100, ils)}
          {slider("invest", "מתוכו להשקעה בחודש", 0, 20000, 250, ils)}
          {slider("ret", "תשואה שנתית משוערת", 0, 12, 0.5, (v) => `${v}%`)}
          {slider("inflation", "אינפלציה", 0, 8, 0.5, (v) => `${v}%`)}
          {slider("growth", "עלייה שנתית בשכר", 0, 10, 0.5, (v) => `${v}%`)}
          {slider("shock", "הוצאה בלתי צפויה (בחודש 6)", 0, 100000, 1000, ils)}
          {slider("years", "שנים קדימה", 1, 30, 1, (v) => `${v}`)}
        </div>
        <div className="lg:col-span-3">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3">
            <span className="text-sm text-ink-3">בתרחיש הבסיס, בעוד {a.years} שנים:</span>
            <Money value={final.total.toFixed(0)} decimals={0} className="text-[28px] font-bold" />
          </div>
          {goals.length ? (
            <div className="mb-4 flex flex-wrap gap-2">
              {goals.map((g) => (
                <Chip key={g.id} selected={goalId === g.id} onClick={() => setGoalId(goalId === g.id ? null : g.id)} className="min-h-9 px-3 py-1 text-sm">
                  {g.name}
                </Chip>
              ))}
            </div>
          ) : null}
          <ScenarioChart data={data} target={goalLine} />
          {goal && reach ? (
            <p className="mt-3 text-xs text-ink-3">מתי יצטבר החיסכון הנוסף שחסר ל״{goal.name}״ (מעבר למה שכבר נחסך עבורו):</p>
          ) : null}
          {goal && reach ? (
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              {(["שמרני", "בסיס", "אופטימי"] as const).map((l, i) => (
                <div key={l} className="rounded-2xl bg-paper p-3">
                  <p className="text-xs text-ink-3">{l}</p>
                  <p className="mt-0.5 text-sm font-semibold">{reach[i] === null ? `לא בתוך ${a.years} שנים` : reach[i] === 0 ? "כבר שם" : monthYear(addMonths(new Date().toISOString().slice(0, 10), reach[i]!))}</p>
                </div>
              ))}
            </div>
          ) : null}
          <p className="mt-4 text-xs leading-relaxed text-ink-3">
            התרחיש השמרני מניח תשואה נמוכה ב-3%, אינפלציה גבוהה ב-1% והוצאות גבוהות ב-5%; האופטימי — תשואה גבוהה ב-2% ושכר שעולה מהר יותר. הסימולציה מתייחסת לכל הנכסים הנזילים וההשקעות יחד. תשואות הן היפותטיות בלבד ואינן מובטחות; זו אינה המלצת השקעה.
          </p>
        </div>
      </div>
    </Card>
  );
}
