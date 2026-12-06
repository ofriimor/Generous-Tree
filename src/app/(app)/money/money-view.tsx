"use client";

import { Download, FileUp, Pencil, Plus, Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { importCsv, saveBudget } from "@/app/actions";
import { CashflowBars, Donut, HBars, type CashflowBar } from "@/components/finance/charts";
import { InsightCard } from "@/components/finance/insight-card";
import { TransactionList } from "@/components/finance/transactions";
import { Money, Pct, Sheet, useToast } from "@/components/ui/feedback";
import { CategoryBadge } from "@/components/ui/icon";
import { AmountInput, Toggle } from "@/components/ui/inputs";
import { Badge, Button, Card, EmptyState, Field, Input, Progress, Segmented, SectionTitle, Select, Tip, cn } from "@/components/ui/primitives";
import { splitCsv, type CsvMapping } from "@/lib/csv";
import { PAYMENT_METHOD_LABELS, TX_KIND_LABELS } from "@/lib/domain/defaults";
import { hebrewDate, type PeriodKey } from "@/lib/domain/periods";
import { formatPercent } from "@/lib/money";
import type { CategoryView, InsightView, TxView } from "@/lib/view-types";

interface Slice {
  id: string;
  name: string;
  color: string;
  icon: string;
  amount: number;
  share: number;
  count: number;
  budget: number | null;
  budgetUsed: number | null;
  change: number | null;
}
interface BudgetRow {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  amount: string;
  spent: string;
  remaining: string;
  used: number;
  projected: string | null;
  previous: string;
  state: "ok" | "approaching" | "over";
}

type Props = {
  period: PeriodKey;
  periodLabel: string;
  range: { start: string; end: string };
  tab: "overview" | "transactions" | "budgets";
  summary: {
    income: string;
    expenses: string;
    net: string;
    savingsRate: string | null;
    avgDaily: string;
    contributions: string;
    largest: { name: string; amount: string } | null;
    prevIncome: string | null;
    prevExpenses: string | null;
    prevSavingsRate: string | null;
  };
  slices: Slice[];
  bars: CashflowBar[];
  stackCats: { id: string; name: string; color: string }[];
  merchants: { label: string; value: number; sub?: string }[];
  weekdays: { label: string; value: number }[];
  thirds: { label: string; value: number }[];
  split: { essential: number; discretionary: number; uncategorized: number };
  recurring: { merchant: string; amount: string; subscription: boolean; priceChanged: boolean; next: string }[];
  unusual: TxView[];
  transactions: TxView[];
  categories: CategoryView[];
  accounts: { id: string; name: string; type: string }[];
  budgets: BudgetRow[];
  unbudgeted: CategoryView[];
  insights: InsightView[];
};

const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: "day", label: "יום" },
  { value: "week", label: "שבוע" },
  { value: "month", label: "חודש" },
  { value: "quarter", label: "רבעון" },
  { value: "year", label: "שנה" },
  { value: "all", label: "הכל" },
  { value: "custom", label: "מותאם" },
];

function change(cur: string, prev: string | null) {
  if (!prev || Number(prev) === 0) return null;
  return Number(cur) / Number(prev) - 1;
}

export function MoneyView(p: Props) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [from, setFrom] = useState(p.range.start);
  const [to, setTo] = useState(p.range.end);
  const nav = (params: Record<string, string>) => {
    const q = new URLSearchParams({ period: p.period, tab: p.tab, ...params });
    start(() => router.push(`${path}?${q.toString()}`, { scroll: false }));
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 pt-2 lg:pt-0">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">לאן הכסף שלי הולך?</h1>
          <p className="mt-1 text-[15px] text-ink-3">
            {p.range.start === p.range.end ? hebrewDate(p.range.start, true) : `${hebrewDate(p.range.start, true)} – ${hebrewDate(p.range.end, true)}`}
          </p>
        </div>
        <Segmented label="תצוגה" value={p.tab} onChange={(tab) => nav({ tab })} options={[{ value: "overview", label: "סקירה" }, { value: "transactions", label: "פעולות" }, { value: "budgets", label: "תקציבים" }]} />
      </header>

      {p.tab !== "budgets" ? (
        <div className={cn("flex flex-wrap items-center gap-3 transition-opacity", pending && "opacity-60")}>
          <Segmented label="תקופה" size="sm" value={p.period} onChange={(period) => (period === "custom" ? nav({ period, from, to }) : nav({ period }))} options={PERIODS} />
          {p.period === "custom" ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                nav({ from, to });
              }}
            >
              <Input type="date" aria-label="מתאריך" dir="ltr" className="h-9 w-40 text-sm" value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-ink-3">–</span>
              <Input type="date" aria-label="עד תאריך" dir="ltr" className="h-9 w-40 text-sm" value={to} onChange={(e) => setTo(e.target.value)} />
              <Button size="sm" type="submit">
                הצגה
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}

      {p.tab === "overview" ? <Overview {...p} /> : null}
      {p.tab === "transactions" ? <Transactions {...p} /> : null}
      {p.tab === "budgets" ? <Budgets {...p} /> : null}
    </div>
  );
}

function Stat({ label, value, delta, invert, tip }: { label: string; value: React.ReactNode; delta?: number | null; invert?: boolean; tip?: string }) {
  const good = delta === null || delta === undefined ? null : invert ? delta < 0 : delta > 0;
  return (
    <div className="card p-4 sm:p-5">
      <p className="flex items-center gap-1.5 text-[13px] text-ink-3">
        {label}
        {tip ? <Tip text={tip} /> : null}
      </p>
      <div className="mt-1 text-[22px] font-bold tracking-tight">{value}</div>
      {delta !== null && delta !== undefined ? (
        <p className={cn("mt-1 text-xs", good ? "text-green-ink" : "text-clay-ink")}>
          {delta > 0 ? "▲" : "▼"} <span className="num">{formatPercent(Math.abs(delta), { decimals: 0 })}</span> מהתקופה הקודמת
        </p>
      ) : null}
    </div>
  );
}

function Overview(p: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const total = p.slices.reduce((a, s) => a + s.amount, 0);
  const donut = useMemo(() => {
    const top = p.slices.slice(0, 7).map((s) => ({ id: s.id, name: s.name, value: s.amount, color: s.color }));
    const rest = p.slices.slice(7).reduce((a, s) => a + s.amount, 0);
    return rest > 0 ? [...top, { id: "__other", name: "אחר", value: rest, color: "#B8B8AE" }] : top;
  }, [p.slices]);
  const selectedTx = selected ? p.transactions.filter((t) => (t.categoryId ?? "none") === selected && (t.kind === "expense" || t.kind === "refund")) : [];
  const s = p.summary;
  const splitTotal = p.split.essential + p.split.discretionary + p.split.uncategorized;

  if (!p.transactions.length && Number(s.expenses) === 0 && Number(s.income) === 0) {
    return (
      <Card>
        <EmptyState icon={<Search className="size-7" />} title="אין פעולות בתקופה הזו" body="אפשר לבחור תקופה אחרת, להוסיף פעולה או לייבא קובץ מהבנק או מחברת האשראי." />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat label="הכנסות" value={<Money value={s.income} decimals={0} />} delta={change(s.income, s.prevIncome)} />
        <Stat label="הוצאות" value={<Money value={s.expenses} decimals={0} />} delta={change(s.expenses, s.prevExpenses)} invert tip="הוצאות צריכה בלבד. העברות בין חשבונות, תשלום חיוב אשראי והשקעות לא נספרים כאן." />
        <Stat label="תזרים נטו" value={<Money value={s.net} decimals={0} tone="auto" />} />
        <Stat label="שיעור חיסכון" value={<Pct value={s.savingsRate} />} tip="החלק מההכנסה שנשאר אחרי ההוצאות." />
        <Stat label="ממוצע הוצאה ליום" value={<Money value={s.avgDaily} decimals={0} />} />
        <Stat label="הקטגוריה הגדולה" value={s.largest ? <span className="text-lg">{s.largest.name}</span> : "—"} />
        <Stat label="הופקד להשקעות" value={<Money value={s.contributions} decimals={0} />} tip="כסף שעבר לחשבונות השקעה. זו לא הוצאה — הכסף עדיין שלך." />
        <Stat label="הכרחי / פנאי" value={splitTotal ? <span className="num text-lg">{Math.round((p.split.essential / splitTotal) * 100)}% / {Math.round((p.split.discretionary / splitTotal) * 100)}%</span> : "—"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <SectionTitle title="לפי קטגוריה" subtitle="לחיצה על קטגוריה מציגה את הפעולות שלה" />
          {donut.length ? (
            <>
              <Donut data={donut} total={total} selected={selected} onSelect={setSelected} centerLabel="סך ההוצאות" />
              <ul className="mt-5 space-y-1">
                {p.slices.map((sl) => (
                  <li key={sl.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(selected === sl.id ? null : sl.id)}
                      aria-pressed={selected === sl.id}
                      className={cn("flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-start transition-colors", selected === sl.id ? "bg-mist" : "hover:bg-mist/50")}
                    >
                      <CategoryBadge icon={sl.icon} color={sl.color} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[15px] font-medium">{sl.name}</span>
                          <Money value={sl.amount} decimals={0} className="text-[15px] font-semibold" />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
                          <span>
                            <span className="num">{formatPercent(sl.share, { decimals: 0 })}</span> · {sl.count} פעולות
                            {sl.change !== null ? (
                              <span className={sl.change > 0 ? "text-clay-ink" : "text-green-ink"}>
                                {" "}
                                · {sl.change > 0 ? "▲" : "▼"} <span className="num">{formatPercent(Math.abs(sl.change), { decimals: 0 })}</span>
                              </span>
                            ) : null}
                          </span>
                          {sl.budgetUsed !== null ? <span className={sl.budgetUsed > 1 ? "text-clay-ink" : ""}>{Math.round(sl.budgetUsed * 100)}% מהתקציב</span> : null}
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="py-10 text-center text-sm text-ink-3">אין הוצאות בתקופה הזו</p>
          )}
        </Card>

        <div className="space-y-5 lg:col-span-3">
          {selected ? (
            <Card>
              <SectionTitle
                title={p.slices.find((x) => x.id === selected)?.name ?? "אחר"}
                action={
                  <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                    <X className="size-4" /> סגירה
                  </Button>
                }
              />
              <TransactionList items={selectedTx} emptyText="אין פעולות" />
            </Card>
          ) : null}
          <Card>
            <SectionTitle title="הכנסות מול הוצאות" />
            <CashflowBars data={p.bars} categories={p.stackCats} />
            <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2" aria-label="מקרא">
              <li className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-green" /> הכנסות
              </li>
              {p.stackCats.map((c) => (
                <li key={c.id} className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ background: c.color }} /> {c.name}
                </li>
              ))}
            </ul>
          </Card>
          <div className="grid gap-5 sm:grid-cols-2">
            <Card>
              <SectionTitle title="איפה הוצאתי הכי הרבה" />
              {p.merchants.length ? <HBars data={p.merchants} color="#4c6589" /> : <p className="text-sm text-ink-3">אין נתונים</p>}
            </Card>
            <Card>
              <SectionTitle title="לפי ימים בשבוע" />
              <HBars data={p.weekdays} color="#97ACC8" />
            </Card>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <SectionTitle title="לאורך החודש" subtitle="מתי בחודש יוצא הכסף" />
          <HBars data={p.thirds} color="#437742" />
        </Card>
        <Card>
          <SectionTitle title="חיובים קבועים ומנויים" />
          {p.recurring.length ? (
            <ul className="space-y-3">
              {p.recurring.slice(0, 8).map((r) => (
                <li key={r.merchant} className="flex items-center justify-between gap-2 text-[15px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{r.merchant}</span>
                    {r.subscription ? <Badge tone="blue">מנוי</Badge> : null}
                    {r.priceChanged ? <Badge tone="clay">מחיר השתנה</Badge> : null}
                  </span>
                  <Money value={r.amount} className="font-medium" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">נזהה חיובים קבועים אחרי כשלושה חודשים של נתונים.</p>
          )}
        </Card>
        <Card>
          <SectionTitle title="חריגים" subtitle="הוצאות גבוהות בהרבה מהרגיל שלך" />
          <TransactionList items={p.unusual} emptyText="לא נמצאו הוצאות חריגות" />
        </Card>
      </div>

      <section>
        <h2 className="mb-3 text-lg font-semibold tracking-tight">צעד קטן, שינוי גדול</h2>
        {p.insights.length ? (
          <>
            <div className="grid gap-3 lg:grid-cols-2">
              {(showAll ? p.insights : p.insights.slice(0, 4)).map((i) => (
                <InsightCard key={i.id} insight={i} compact />
              ))}
            </div>
            {p.insights.length > 4 ? (
              <Button variant="ghost" className="mt-3 w-full" onClick={() => setShowAll(!showAll)}>
                {showAll ? "פחות" : `עוד ${p.insights.length - 4} המלצות`}
              </Button>
            ) : null}
          </>
        ) : (
          <Card>
            <p className="text-center text-sm text-ink-3">אין כרגע המלצות חדשות. נמשיך לעקוב ונעדכן כשנזהה משהו שימושי.</p>
          </Card>
        )}
      </section>
    </div>
  );
}

function Transactions(p: Props) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [cat, setCat] = useState<string>("all");
  const [method, setMethod] = useState<string>("all");
  const [importOpen, setImportOpen] = useState(false);
  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return p.transactions.filter(
      (t) =>
        (kind === "all" || (kind === "review" ? t.status === "draft" || (t.confidence !== null && t.confidence < 0.7 && t.method !== "manual") : t.kind === kind)) &&
        (cat === "all" || t.categoryId === cat) &&
        (method === "all" || t.paymentMethod === method) &&
        (!needle || `${t.merchant ?? ""} ${t.notes ?? ""} ${t.categoryName ?? ""} ${t.symbol ?? ""}`.toLowerCase().includes(needle)),
    );
  }, [p.transactions, q, kind, cat, method]);
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input aria-label="חיפוש" placeholder="חיפוש לפי בית עסק, קטגוריה או הערה" className="h-11 ps-10" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="סוג" className="h-11 w-auto" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="all">כל הסוגים</option>
          <option value="review">לבדיקה</option>
          {["expense", "income", "transfer", "refund", "investment_buy", "investment_sell", "dividend", "balance_adjustment"].map((k) => (
            <option key={k} value={k}>
              {TX_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
        <Select aria-label="קטגוריה" className="h-11 w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">כל הקטגוריות</option>
          {p.categories
            .filter((c) => !c.parentId)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </Select>
        <Select aria-label="אמצעי תשלום" className="h-11 w-auto" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="all">כל אמצעי התשלום</option>
          {Object.entries(PAYMENT_METHOD_LABELS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </Select>
        <Button variant="secondary" className="h-11" onClick={() => setImportOpen(true)}>
          <FileUp className="size-4" /> ייבוא
        </Button>
        <a href="/api/export?type=transactions" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-mist px-4 text-[15px] font-medium hover:bg-line">
          <Download className="size-4" /> ייצוא
        </a>
      </div>
      <p className="mb-2 text-sm text-ink-3">
        {items.length} פעולות {p.transactions.length >= 1500 ? "(מוצגות 1,500 האחרונות)" : ""}
      </p>
      <TransactionList items={items} groupByDay emptyText="לא נמצאו פעולות" />
      <Sheet open={importOpen} onClose={() => setImportOpen(false)} title="ייבוא פעולות מקובץ" wide>
        <CsvImport accounts={p.accounts} onDone={() => setImportOpen(false)} />
      </Sheet>
    </Card>
  );
}

function CsvImport({ accounts, onDone }: { accounts: Props["accounts"]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const usable = accounts.filter((a) => ["checking", "credit_card", "savings", "cash"].includes(a.type));
  const [accountId, setAccountId] = useState(usable[0]?.id ?? "");
  const [m, setM] = useState<CsvMapping>({ date: 0, merchant: 1, amount: 2, dateFormat: "dmy", negativeIsExpense: true, hasHeader: true });
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();
  const rows = useMemo(() => (text ? splitCsv(text).slice(0, 6) : []), [text]);
  const cols = rows[0]?.length ?? 0;
  const header = m.hasHeader ? rows[0] : undefined;
  const colOpts = Array.from({ length: cols }, (_, i) => ({ i, label: header?.[i] || `עמודה ${i + 1}` }));
  const acc = usable.find((a) => a.id === accountId);

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-ink-2">אפשר לייצא קובץ CSV מאתר הבנק או מחברת האשראי ולהעלות אותו כאן. הקובץ מעובד בשרת ולא נשמר. פעולות שכבר יובאו לא ייובאו פעמיים.</p>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-line bg-white p-6 text-center hover:border-green">
        <FileUp className="size-6 text-green" />
        <span className="text-sm font-medium">{name || "בחירת קובץ CSV"}</span>
        <input
          type="file"
          accept=".csv,text/csv,.txt"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 2_000_000) return setResult("הקובץ גדול מדי (עד 2MB)");
            setName(f.name);
            const buf = await f.arrayBuffer();
            // Israeli bank exports are often Windows-1255; fall back when UTF-8 decoding fails.
            let t = new TextDecoder("utf-8").decode(buf);
            if (t.includes("�")) t = new TextDecoder("windows-1255").decode(buf);
            setText(t);
          }}
        />
      </label>
      {rows.length ? (
        <>
          <div className="overflow-x-auto rounded-2xl bg-white p-3 text-xs">
            <table className="w-full">
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={i === 0 && m.hasHeader ? "font-semibold" : ""}>
                    {r.map((c, j) => (
                      <td key={j} className="whitespace-nowrap px-2 py-1">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {(["date", "merchant", "amount"] as const).map((k) => (
              <Field key={k} label={{ date: "תאריך", merchant: "תיאור / בית עסק", amount: "סכום" }[k]}>
                <Select value={m[k]} onChange={(e) => setM({ ...m, [k]: Number(e.target.value) })}>
                  {colOpts.map((c) => (
                    <option key={c.i} value={c.i}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="פורמט תאריך">
              <Select value={m.dateFormat} onChange={(e) => setM({ ...m, dateFormat: e.target.value as CsvMapping["dateFormat"] })}>
                <option value="dmy">יום/חודש/שנה</option>
                <option value="ymd">שנה-חודש-יום</option>
                <option value="mdy">חודש/יום/שנה</option>
              </Select>
            </Field>
            <Field label="לחשבון">
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {usable.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex items-center justify-between rounded-2xl bg-white p-3">
            <span className="text-sm">סכום שלילי = הוצאה (דוח בנק)</span>
            <Toggle checked={m.negativeIsExpense} onChange={(v) => setM({ ...m, negativeIsExpense: v })} label="סכום שלילי הוא הוצאה" />
          </div>
          <div className="flex items-center justify-between rounded-2xl bg-white p-3">
            <span className="text-sm">השורה הראשונה היא כותרת</span>
            <Toggle checked={m.hasHeader} onChange={(v) => setM({ ...m, hasHeader: v })} label="שורת כותרת" />
          </div>
        </>
      ) : null}
      {result ? <p className="rounded-2xl bg-cream p-3 text-sm">{result}</p> : null}
      <Button
        size="lg"
        className="w-full"
        loading={pending}
        disabled={!text || !accountId}
        onClick={() =>
          start(async () => {
            const res = await importCsv(text, accountId, m, acc?.type === "credit_card" ? "credit_card" : null);
            if (!res.ok) return setResult(res.error);
            const d = res.data!;
            toast(`יובאו ${d.created} פעולות`);
            setResult(`יובאו ${d.created} פעולות · ${d.skipped} כבר היו קיימות · ${d.failed} לא נקלטו`);
            router.refresh();
            if (d.failed === 0) setTimeout(onDone, 900);
          })
        }
      >
        ייבוא
      </Button>
    </div>
  );
}

function Budgets(p: Props) {
  const [editing, setEditing] = useState<{ categoryId: string; name: string; amount: string } | null>(null);
  const total = p.budgets.reduce((a, b) => a + Number(b.amount), 0);
  const spent = p.budgets.reduce((a, b) => a + Number(b.spent), 0);
  return (
    <div className="space-y-5">
      <Card className="bg-cream">
        <p className="text-sm text-ink-2">תקציב החודש</p>
        <div className="mt-1 flex items-baseline gap-2">
          <Money value={spent} decimals={0} className="text-[34px] font-bold" />
          <span className="text-ink-3">
            מתוך <Money value={total} decimals={0} />
          </span>
        </div>
        <Progress className="mt-4 h-2.5" value={total ? spent / total : 0} color={spent > total ? "var(--color-clay)" : "var(--color-green)"} track="rgb(255 255 255 / 0.7)" label="ניצול תקציב כולל" />
      </Card>
      {p.budgets.length ? (
        <Card>
          <ul className="divide-y divide-line/70">
            {p.budgets.map((b) => (
              <li key={b.categoryId} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-center gap-3">
                  <CategoryBadge icon={b.icon} color={b.color} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{b.name}</span>
                      <span className="text-sm">
                        <Money value={b.spent} decimals={0} className="font-semibold" /> <span className="text-ink-3">/ <Money value={b.amount} decimals={0} /></span>
                      </span>
                    </div>
                    <Progress className="mt-2" value={b.used} color={b.state === "over" ? "var(--color-clay)" : b.state === "approaching" ? "var(--color-sun)" : "var(--color-green)"} label={`ניצול תקציב ${b.name}`} />
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
                      <span>
                        {Number(b.remaining) >= 0 ? (
                          <>
                            נשארו <Money value={b.remaining} decimals={0} />
                          </>
                        ) : (
                          <>
                            חריגה של <Money value={-Number(b.remaining)} decimals={0} />
                          </>
                        )}
                        {" · "}
                        <span className="num">{Math.round(b.used * 100)}%</span>
                        {b.projected ? (
                          <>
                            {" · "}צפי לסוף החודש <Money value={b.projected} decimals={0} />
                          </>
                        ) : null}
                      </span>
                      <span>
                        בחודש שעבר <Money value={b.previous} decimals={0} />
                      </span>
                    </div>
                    {b.state !== "ok" ? (
                      <p className="mt-2 text-[13px] text-ink-2">
                        {b.state === "over" ? "עברנו את מה שתכננת לחודש הזה. אפשר להאט קצת, או לעדכן את התקציב אם הוא לא מציאותי." : "מתקרבים לתקציב — עדיין יש מקום, שווה לשים לב."}
                      </p>
                    ) : null}
                  </div>
                  <button type="button" aria-label={`עריכת תקציב ${b.name}`} onClick={() => setEditing({ categoryId: b.categoryId, name: b.name, amount: String(Math.round(Number(b.amount))) })} className="inline-flex size-9 items-center justify-center rounded-xl text-ink-3 hover:bg-mist">
                    <Pencil className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card>
          <EmptyState icon={<Plus className="size-7" />} title="עוד אין תקציבים" body="תקציב עוזר לראות מראש אם החודש בכיוון הנכון — בלי רגשות אשם." />
        </Card>
      )}
      {p.unbudgeted.length ? (
        <Card>
          <SectionTitle title="הוספת תקציב" />
          <div className="flex flex-wrap gap-2">
            {p.unbudgeted.map((c) => (
              <button key={c.id} type="button" onClick={() => setEditing({ categoryId: c.id, name: c.name, amount: "" })} className="inline-flex h-10 items-center gap-2 rounded-2xl bg-white px-3 text-sm ring-1 ring-line hover:ring-green">
                <CategoryBadge icon={c.icon} color={c.color} size="sm" /> {c.name}
              </button>
            ))}
          </div>
        </Card>
      ) : null}
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing ? `תקציב ל${editing.name}` : ""}>
        {editing ? <BudgetEditor key={editing.categoryId} {...editing} onDone={() => setEditing(null)} /> : null}
      </Sheet>
    </div>
  );
}

function BudgetEditor({ categoryId, amount, onDone }: { categoryId: string; name: string; amount: string; onDone: () => void }) {
  const [v, setV] = useState(amount);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const save = (value: string | null) =>
    start(async () => {
      const res = await saveBudget(categoryId, value);
      if (!res.ok) return setError(res.error);
      toast(value ? "התקציב נשמר" : "התקציב הוסר");
      router.refresh();
      onDone();
    });
  return (
    <div className="space-y-4">
      <AmountInput large autoFocus ariaLabel="סכום חודשי" value={v} onChange={setV} />
      <p className="text-sm text-ink-3">סכום חודשי. ניתן תזכורת עדינה כשמתקרבים אליו.</p>
      {error ? <p className="text-sm text-clay-ink">{error}</p> : null}
      <div className="flex gap-2">
        <Button className="flex-1" size="lg" loading={pending} disabled={!v} onClick={() => save(v)}>
          שמירה
        </Button>
        {amount ? (
          <Button variant="secondary" size="lg" onClick={() => save(null)}>
            הסרה
          </Button>
        ) : null}
      </div>
    </div>
  );
}

