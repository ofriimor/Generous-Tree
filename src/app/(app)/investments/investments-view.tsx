"use client";

import { ChevronLeft, Info, LineChart, Plus, Unplug } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Donut, TrendChart, type SeriesPoint } from "@/components/finance/charts";
import { useShell } from "@/components/shell/app-shell";
import { Delta, Money, Pct, usePrivacy } from "@/components/ui/feedback";
import { Badge, Button, Card, EmptyState, Segmented, SectionTitle, Skeleton, Tip, cn } from "@/components/ui/primitives";
import { formatPercent } from "@/lib/money";

type Range = "1D" | "5D" | "1M" | "6M" | "YTD" | "1Y" | "5Y" | "MAX";
type Dim = "holding" | "type" | "sector" | "country" | "currency" | "account";
interface Holding {
  key: string;
  symbol: string;
  name: string;
  type: string | null;
  currency: string;
  quantity: string;
  avgPrice: string;
  price: string | null;
  priceAsOf: string | null;
  value: string;
  cost: string;
  unrealized: string;
  unrealizedPct: string;
  daily: string | null;
  dailyPct: string | null;
  weight: number;
  hasPrice: boolean;
  account: string;
}

const ALLOC_COLORS = ["#3D7F3C", "#257DE0", "#F47230", "#00B894", "#F2A600", "#EE7FAC", "#6A4CE2", "#EC4647"];

export function InvestmentsView(p: {
  demo: boolean;
  marketConnected: boolean;
  fxNote: string[];
  summary: { value: string; cost: string; unrealized: string; unrealizedPct: string; realized: string; dividends: string; daily: string; dailyPct: string; totalReturn: string; totalReturnPct: string; cash: string; missing: string[] };
  holdings: Holding[];
  allocation: Record<Dim, { key: string; label: string; value: number; weight: number }[]>;
  notes: { title: string; body: string }[];
  brokers: { id: string; name: string; currency: string; cash: string; holdings: string }[];
  hasAny: boolean;
}) {
  const { openQuickAdd } = useShell();
  const { hidden } = usePrivacy();
  const [range, setRange] = useState<Range>("6M");
  const [series, setSeries] = useState<SeriesPoint[] | null>(null);
  const [complete, setComplete] = useState(true);
  const [showInvested, setShowInvested] = useState(p.marketConnected);
  const [sort, setSort] = useState<"value" | "performance" | "name" | "weight">("value");
  const [dim, setDim] = useState<Dim>("holding");
  const s = p.summary;

  useEffect(() => {
    if (!p.hasAny) return;
    let alive = true;
    setSeries(null);
    fetch(`/api/portfolio/history?range=${range}`)
      .then((r) => r.json())
      .then((j: { points: SeriesPoint[]; complete?: boolean }) => {
        if (!alive) return;
        setSeries(j.points ?? []);
        setComplete(j.complete !== false);
      })
      .catch(() => alive && setSeries([]));
    return () => {
      alive = false;
    };
  }, [range, p.hasAny]);

  const sorted = useMemo(() => {
    const h = [...p.holdings];
    if (sort === "performance") h.sort((a, b) => Number(b.unrealizedPct) - Number(a.unrealizedPct));
    else if (sort === "name") h.sort((a, b) => a.symbol.localeCompare(b.symbol));
    else if (sort === "weight") h.sort((a, b) => b.weight - a.weight);
    else h.sort((a, b) => Number(b.value) - Number(a.value));
    return h;
  }, [p.holdings, sort]);

  if (!p.hasAny) {
    return (
      <div className="space-y-5 pt-2 lg:pt-0">
        <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">ההשקעות שלי</h1>
        <Card>
          <EmptyState
            icon={<LineChart className="size-7" />}
            title="עוד אין השקעות בתיק"
            body="אפשר להוסיף החזקות שכבר יש לך (בלי שזה יוריד כסף מהעו״ש) או לתעד קנייה חדשה. עץ נדיב לא מבצע פעולות מסחר — רק עוקב."
            action={
              <Button onClick={() => openQuickAdd("investment")}>
                <Plus className="size-4" /> הוספת השקעה
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const alloc = p.allocation[dim];
  const allocTop = alloc.slice(0, 7);
  const allocRest = alloc.slice(7).reduce((a, x) => a + x.value, 0);
  const donut = [...allocTop.map((a, i) => ({ id: a.key, name: a.label, value: a.value, color: ALLOC_COLORS[i]! })), ...(allocRest > 0 ? [{ id: "__other", name: "אחר", value: allocRest, color: "#B8B8AE" }] : [])];

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3 pt-2 lg:pt-0">
        <h1 className="text-[28px] font-bold tracking-tight lg:text-[32px]">ההשקעות שלי</h1>
        <Button variant="secondary" onClick={() => openQuickAdd("investment")}>
          <Plus className="size-4" /> פעולה בתיק
        </Button>
      </header>

      {!p.marketConnected ? (
        <div className="flex items-start gap-3 rounded-[22px] bg-blue-soft p-4 text-sm leading-relaxed text-blue-ink">
          <Unplug className="mt-0.5 size-4 shrink-0" />
          <p>
            אין כרגע חיבור לספק נתוני שוק, ולכן ההחזקות מוצגות לפי <strong>עלות הרכישה</strong> ולא לפי מחיר נוכחי. לא נציג מחירים שאינם אמיתיים. {p.demo ? "בסביבת ההדגמה אין מפתח לספק הנתונים." : "אפשר לחבר ספק בהגדרות השרת (TWELVE_DATA_API_KEY)."}
          </p>
        </div>
      ) : null}

      <Card className="p-6 lg:p-7">
        <p className="text-[15px] text-ink-3">שווי התיק</p>
        <Money value={s.value} decimals={0} className="mt-1 text-[44px] font-bold leading-none tracking-tight lg:text-[52px]" />
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          {p.marketConnected ? (
            <span className="flex items-center gap-1.5">
              <Delta value={s.daily} pct={s.dailyPct} />
              <span className="text-sm text-ink-3">היום</span>
            </span>
          ) : null}
          <span className="flex items-center gap-1.5">
            <Delta value={s.totalReturn} pct={s.totalReturnPct} />
            <span className="text-sm text-ink-3">תשואה כוללת</span>
          </span>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label="טווח זמן"
            size="sm"
            value={range}
            onChange={setRange}
            options={(["1D", "5D", "1M", "6M", "YTD", "1Y", "5Y", "MAX"] as Range[]).map((r) => ({ value: r, label: r }))}
          />
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={showInvested} onChange={(e) => setShowInvested(e.target.checked)} className="size-4 accent-[var(--color-green)]" />
            השוואה לסכום שהושקע
          </label>
        </div>
        <div className="mt-4">
          {series === null ? (
            <Skeleton className="h-[260px] w-full" />
          ) : series.length ? (
            <TrendChart data={showInvested ? series : series.map((x) => ({ date: x.date, label: x.label, value: x.value }))} height={260} name="שווי התיק" secondName={showInvested ? "סכום שהושקע" : undefined} />
          ) : (
            <div className="flex h-[260px] items-center justify-center text-sm text-ink-3">{range === "1D" || range === "5D" ? "גרף תוך-יומי זמין רק עם חיבור לנתוני שוק" : "אין עדיין נתונים לטווח הזה"}</div>
          )}
          {showInvested && series?.length ? (
            <ul className="mt-3 flex gap-4 text-[13px] text-ink-2" aria-label="מקרא">
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-green" /> שווי התיק
              </li>
              <li className="flex items-center gap-1.5">
                <svg width="16" height="4" aria-hidden>
                  <line x1="0" y1="2" x2="16" y2="2" stroke="#97ACC8" strokeWidth="2" strokeDasharray="4 3" />
                </svg>
                סכום שהושקע (הפקדות אינן רווח)
              </li>
            </ul>
          ) : null}
          {!complete ? <p className="mt-2 text-xs text-ink-3">בתאריכים שאין להם מחיר היסטורי, ההחזקה מוצגת לפי עלות.</p> : null}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Tile label="סכום שהושקע" value={<Money value={s.cost} decimals={0} />} tip="עלות הרכישה של ההחזקות הנוכחיות, כולל עמלות." />
        <Tile label="רווח/הפסד לא ממומש" value={<Money value={s.unrealized} decimals={0} tone="auto" signed />} sub={<Pct value={s.unrealizedPct} signed tone="auto" />} />
        <Tile label="רווח ממומש" value={<Money value={s.realized} decimals={0} tone="auto" signed />} tip="רווח או הפסד ממכירות שכבר בוצעו." />
        <Tile label="דיבידנדים" value={<Money value={s.dividends} decimals={0} />} />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <SectionTitle
            title="ההחזקות שלי"
            action={
              <select aria-label="מיון" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-9 rounded-xl bg-mist px-3 text-sm">
                <option value="value">לפי שווי</option>
                <option value="performance">לפי ביצועים</option>
                <option value="weight">לפי משקל</option>
                <option value="name">לפי שם</option>
              </select>
            }
          />
          <ul className="-mx-2">
            {sorted.map((h) => (
              <li key={h.key}>
                <Link href={`/investments/${encodeURIComponent(h.symbol)}`} className="flex items-center gap-3 rounded-2xl px-2 py-3 transition-colors hover:bg-mist/50">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-blue-soft text-[11px] font-bold text-blue-ink" dir="ltr">
                    {h.symbol.slice(0, 4)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold" dir="ltr">
                        {h.symbol}
                      </span>
                      <Money value={h.value} decimals={0} className="font-semibold" />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[13px] text-ink-3">
                      <span className="truncate">
                        {h.name} · <span className="num">{Number(h.quantity).toLocaleString("he-IL", { maximumFractionDigits: 4 })}</span> יח׳
                      </span>
                      {h.hasPrice ? (
                        <Pct value={h.unrealizedPct} signed tone="auto" className="font-medium" />
                      ) : (
                        <Badge>לפי עלות</Badge>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist">
                        <div className="h-full rounded-full bg-blue" style={{ width: `${h.weight * 100}%` }} />
                      </div>
                      <span className="num w-10 text-end text-xs text-ink-3">{formatPercent(h.weight, { decimals: 0 })}</span>
                    </div>
                  </div>
                  <ChevronLeft className="size-4 shrink-0 text-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-2">
          <SectionTitle title="פיזור התיק" />
          <Segmented
            label="פיזור לפי"
            size="sm"
            className="mb-4 w-full"
            value={dim}
            onChange={setDim}
            options={[
              { value: "holding", label: "החזקה" },
              { value: "type", label: "סוג" },
              { value: "sector", label: "סקטור" },
              { value: "currency", label: "מטבע" },
              { value: "account", label: "חשבון" },
            ]}
          />
          <Donut data={donut} total={donut.reduce((a, d) => a + d.value, 0)} centerLabel="שווי" />
          <ul className="mt-4 space-y-2">
            {donut.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: d.color }} />
                  <span className="truncate">{d.name}</span>
                </span>
                <span className={cn("num font-medium", hidden && "privacy-blur")}>{Math.round((d.value / (donut.reduce((a, x) => a + x.value, 0) || 1)) * 100)}%</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {p.notes.length ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold tracking-tight">כדאי לדעת על התיק שלך</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {p.notes.map((n) => (
              <div key={n.title} className="rounded-[22px] bg-blue-soft p-5">
                <h3 className="font-semibold">{n.title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-ink-2">{n.body}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-ink-3">מידע לימודי בלבד. עץ נדיב אינו יועץ השקעות מורשה ואינו ממליץ לקנות או למכור ניירות ערך.</p>
        </section>
      ) : null}

      <Card>
        <SectionTitle title="חשבונות השקעה" />
        <ul className="divide-y divide-line/70">
          {p.brokers.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div>
                <p className="font-medium">{b.name}</p>
                <p className="text-[13px] text-ink-3">
                  מזומן בחשבון: <Money value={b.cash} currency={b.currency} />
                </p>
              </div>
              <Money value={b.holdings} decimals={0} className="font-semibold" />
            </li>
          ))}
        </ul>
        {p.fxNote.length ? (
          <p className="mt-4 flex items-start gap-1.5 text-xs text-ink-3">
            <Info className="mt-0.5 size-3.5 shrink-0" /> שער המרה לא עדכני: {p.fxNote.join(" · ")}
          </p>
        ) : null}
      </Card>
    </div>
  );
}

function Tile({ label, value, sub, tip }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tip?: string }) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="flex items-center gap-1.5 text-[13px] text-ink-3">
        {label}
        {tip ? <Tip text={tip} /> : null}
      </p>
      <div className="mt-1 text-[22px] font-bold tracking-tight">{value}</div>
      {sub ? <div className="mt-0.5 text-sm">{sub}</div> : null}
    </div>
  );
}
