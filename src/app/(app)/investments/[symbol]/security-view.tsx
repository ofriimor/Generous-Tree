"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { TrendChart, type SeriesPoint } from "@/components/finance/charts";
import { TransactionList } from "@/components/finance/transactions";
import { Delta, Money, Pct } from "@/components/ui/feedback";
import { Badge, Card, Segmented, SectionTitle, Skeleton } from "@/components/ui/primitives";
import { formatNumber, formatPercent } from "@/lib/money";
import type { TxView } from "@/lib/view-types";

type Range = "1D" | "5D" | "1M" | "6M" | "YTD" | "1Y" | "5Y" | "MAX";
const TYPE_LABEL: Record<string, string> = { stock: "מניה", etf: "קרן סל", fund: "קרן", bond: "אג״ח", crypto: "קריפטו", other: "אחר" };

export function SecurityView(p: {
  symbol: string;
  name: string;
  type: string | null;
  exchange: string | null;
  currency: string;
  connected: boolean;
  quote: { price: string; change: string | null; changePct: string | null; asOf: string; open: boolean | null; volume: string | null; low52: string | null; high52: string | null } | null;
  position: { quantity: string; avgPrice: string; valueBase: string; costBase: string; unrealized: string; unrealizedPct: string; weight: number | null; valuedAtCost: boolean } | null;
  profile: { description: string | null; industry: string | null; website: string | null; country: string | null } | null;
  stats: { marketCap: string | null; peRatio: string | null; dividendYield: string | null } | null;
  sector: string | null;
  transactions: TxView[];
}) {
  const [range, setRange] = useState<Range>("1M");
  const [points, setPoints] = useState<SeriesPoint[] | null>(null);
  useEffect(() => {
    if (!p.connected) return setPoints([]);
    let alive = true;
    setPoints(null);
    fetch(`/api/market/history?symbol=${encodeURIComponent(p.symbol)}&range=${range}`)
      .then((r) => r.json())
      .then((j: { points: { date: string; close: number }[] }) => {
        if (!alive) return;
        setPoints(j.points.map((x) => ({ date: x.date, label: range === "1D" || range === "5D" ? x.date.slice(11, 16) || x.date.slice(5, 10) : x.date.slice(0, 10).split("-").reverse().slice(0, 2).join("."), value: x.close })));
      })
      .catch(() => alive && setPoints([]));
    return () => {
      alive = false;
    };
  }, [range, p.symbol, p.connected]);
  const first = points?.[0]?.value;
  const last = points?.[points.length - 1]?.value;
  const rangeChange = first && last ? last / first - 1 : null;
  const up = (rangeChange ?? Number(p.quote?.changePct ?? 0)) >= 0;

  const facts: [string, string | null][] = [
    ["שווי שוק", p.stats?.marketCap ? formatCompact(Number(p.stats.marketCap)) : null],
    ["מכפיל רווח (P/E)", p.stats?.peRatio ? formatNumber(p.stats.peRatio, 1) : null],
    ["תשואת דיבידנד", p.stats?.dividendYield ? formatPercent(Number(p.stats.dividendYield) > 1 ? Number(p.stats.dividendYield) / 100 : p.stats.dividendYield, { decimals: 2 }) : null],
    ["טווח 52 שבועות", p.quote?.low52 && p.quote.high52 ? `${formatNumber(p.quote.low52, 2)} – ${formatNumber(p.quote.high52, 2)}` : null],
    ["מחזור מסחר", p.quote?.volume ? formatCompact(Number(p.quote.volume)) : null],
    ["סקטור", p.sector],
    ["תעשייה", p.profile?.industry ?? null],
    ["בורסה", p.exchange],
    ["מצב השוק", p.quote?.open === null || p.quote?.open === undefined ? null : p.quote.open ? "פתוח" : "סגור"],
  ];

  return (
    <div className="space-y-5">
      <Link href="/investments" className="inline-flex items-center gap-1 pt-2 text-sm font-medium text-ink-3 hover:text-ink lg:pt-0">
        <ArrowRight className="size-4" /> השקעות
      </Link>
      <Card className="p-6 lg:p-7">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight" dir="ltr">
            {p.symbol}
          </h1>
          {p.type ? <Badge tone="blue">{TYPE_LABEL[p.type] ?? p.type}</Badge> : null}
        </div>
        <p className="text-[15px] text-ink-3">{p.name}</p>
        {p.quote ? (
          <>
            <Money value={p.quote.price} currency={p.currency} decimals={2} className="mt-4 text-[44px] font-bold leading-none tracking-tight" />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <Delta value={p.quote.change} pct={p.quote.changePct} currency={p.currency} />
              <span className="text-ink-3">היום</span>
              <Badge>
                מחיר מעוכב · Twelve Data · {new Date(p.quote.asOf).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem" })}
              </Badge>
            </div>
          </>
        ) : (
          <p className="mt-4 rounded-2xl bg-blue-soft p-3 text-sm text-blue-ink">אין כרגע מחיר עדכני לנייר הזה{p.connected ? "" : " — אין חיבור לספק נתוני שוק"}.</p>
        )}
        {p.connected ? (
          <div className="mt-6">
            <Segmented label="טווח זמן" size="sm" value={range} onChange={setRange} options={(["1D", "5D", "1M", "6M", "YTD", "1Y", "5Y", "MAX"] as Range[]).map((r) => ({ value: r, label: r }))} />
            <div className="mt-4">
              {points === null ? <Skeleton className="h-[260px]" /> : <TrendChart data={points} height={260} name="מחיר" currency={p.currency} color={up ? "#437742" : "#BC7265"} />}
            </div>
            {rangeChange !== null ? (
              <p className="mt-2 text-sm text-ink-3">
                שינוי בטווח: <Pct value={rangeChange} signed tone="auto" />
              </p>
            ) : null}
          </div>
        ) : null}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle title="ההחזקה שלי" />
          {p.position ? (
            <dl className="grid grid-cols-2 gap-4">
              <Fact label="שווי" value={<Money value={p.position.valueBase} decimals={0} />} />
              <Fact label="רווח/הפסד" value={<span className="flex flex-col"><Money value={p.position.unrealized} decimals={0} tone="auto" signed /><Pct value={p.position.unrealizedPct} signed tone="auto" className="text-sm" /></span>} />
              <Fact label="כמות" value={<span className="num">{formatNumber(p.position.quantity, 4)}</span>} />
              <Fact label="מחיר קנייה ממוצע" value={<Money value={p.position.avgPrice} currency={p.currency} decimals={2} />} />
              <Fact label="עלות כוללת" value={<Money value={p.position.costBase} decimals={0} />} />
              <Fact label="משקל בתיק" value={p.position.weight !== null ? <Pct value={p.position.weight} /> : "—"} />
            </dl>
          ) : (
            <p className="text-sm text-ink-3">אין כרגע החזקה בנייר הזה.</p>
          )}
          {p.position?.valuedAtCost ? <p className="mt-3 text-xs text-ink-3">השווי מוצג לפי עלות כי אין מחיר עדכני.</p> : null}
        </Card>
        {facts.some(([, v]) => v) || p.profile?.description ? (
          <Card>
            <SectionTitle title="נתוני מפתח" />
            <dl className="grid grid-cols-2 gap-4">
              {facts
                .filter(([, v]) => v)
                .map(([l, v]) => (
                  <Fact key={l} label={l} value={<span className="text-base">{v}</span>} />
                ))}
            </dl>
            {p.profile?.description ? <p className="mt-4 line-clamp-6 text-sm leading-relaxed text-ink-2" dir="ltr">{p.profile.description}</p> : null}
          </Card>
        ) : null}
      </div>

      <Card>
        <SectionTitle title="הפעולות שלי" />
        <TransactionList items={p.transactions} />
      </Card>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-ink-3">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold">{value}</dd>
    </div>
  );
}

function formatCompact(n: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
