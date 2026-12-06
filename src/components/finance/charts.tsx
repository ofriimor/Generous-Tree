"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { usePrivacy } from "@/components/ui/feedback";
import { formatMoney } from "@/lib/money";

/*
 * Chart conventions (see docs/DESIGN_SYSTEM.md): single axis, thin 2px lines,
 * recessive grid, crosshair tooltip on lines, per-mark tooltip on bars,
 * text in text inks (never series color), legend for ≥ 2 series.
 * The x-axis is reversed for RTL so time flows right → left like the text.
 */

const INK3 = "#6b7067";
const GRID = "#ecebe5";
const compact = (v: number) =>
  Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}K` : String(Math.round(v));

function TooltipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-[150px] rounded-2xl bg-white px-3.5 py-2.5 text-sm shadow-lift ring-1 ring-line" dir="rtl">
      <p className="mb-1 text-xs text-ink-3">{title}</p>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-2">
            {r.color ? <span className="size-2 rounded-full" style={{ background: r.color }} /> : null}
            {r.label}
          </span>
          <span className="num font-semibold">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export interface SeriesPoint {
  date: string;
  label: string;
  value: number;
  value2?: number;
}

/** Net worth / portfolio value over time. Optional second line (e.g. invested capital). */
export function TrendChart({
  data,
  height = 220,
  color = "#437742",
  name = "שווי",
  secondName,
  currency = "ILS",
  showAxis = true,
}: {
  data: SeriesPoint[];
  height?: number;
  color?: string;
  name?: string;
  secondName?: string;
  currency?: string;
  showAxis?: boolean;
}) {
  const { hidden } = usePrivacy();
  const values = data.flatMap((d) => [d.value, d.value2 ?? d.value]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.15 || Math.abs(max) * 0.05 || 1;
  const gid = useMemo(() => `g${Math.random().toString(36).slice(2, 8)}`, []);
  if (!data.length) return <div style={{ height }} className="flex items-center justify-center text-sm text-ink-3">אין עדיין מספיק נתונים לגרף</div>;
  return (
    <div style={{ height }} className={hidden ? "privacy-blur" : undefined} role="img" aria-label={`גרף ${name} לאורך זמן`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.16} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          {showAxis ? <CartesianGrid vertical={false} stroke={GRID} /> : null}
          <XAxis dataKey="label" reversed hide={!showAxis} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: INK3 }} minTickGap={28} />
          <YAxis domain={[min - pad, max + pad]} hide={!showAxis} orientation="right" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: INK3 }} tickFormatter={compact} width={44} />
          <Tooltip
            cursor={{ stroke: "#20241f", strokeOpacity: 0.25, strokeWidth: 1 }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TooltipBox
                  title={(payload[0]!.payload as SeriesPoint).label}
                  rows={[
                    { label: name, value: formatMoney(Number(payload[0]!.payload.value), currency, { decimals: 0 }), color },
                    ...(secondName && payload[0]!.payload.value2 !== undefined
                      ? [{ label: secondName, value: formatMoney(Number(payload[0]!.payload.value2), currency, { decimals: 0 }), color: "#97ACC8" }]
                      : []),
                  ]}
                />
              ) : null
            }
          />
          {secondName ? <Area type="monotone" dataKey="value2" stroke="#97ACC8" strokeWidth={2} strokeDasharray="4 4" fill="transparent" isAnimationActive={false} /> : null}
          <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill={`url(#${gid})`} activeDot={{ r: 5, strokeWidth: 2, stroke: "#fff" }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface DonutSlice {
  id: string;
  name: string;
  value: number;
  color: string;
}

export function Donut({ data, total, onSelect, selected, centerLabel }: { data: DonutSlice[]; total: number; onSelect?: (id: string | null) => void; selected?: string | null; centerLabel: string }) {
  const { hidden } = usePrivacy();
  const [hover, setHover] = useState<string | null>(null);
  const focus = data.find((d) => d.id === (hover ?? selected));
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[260px]">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius="68%"
            outerRadius="98%"
            paddingAngle={data.length > 1 ? 1.5 : 0}
            cornerRadius={4}
            stroke="#fff"
            strokeWidth={2}
            startAngle={90}
            endAngle={-270}
            onMouseEnter={(_, i) => setHover(data[i]?.id ?? null)}
            onMouseLeave={() => setHover(null)}
            onClick={(_, i) => onSelect?.(data[i]?.id === selected ? null : data[i]?.id ?? null)}
            isAnimationActive
            animationDuration={600}
          >
            {data.map((d) => (
              <Cell key={d.id} fill={d.color} opacity={selected && selected !== d.id ? 0.35 : 1} style={{ cursor: onSelect ? "pointer" : undefined, outline: "none" }} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="max-w-[60%] truncate text-xs text-ink-3">{focus ? focus.name : centerLabel}</span>
        <span className={`num text-2xl font-bold ${hidden ? "privacy-blur" : ""}`}>{formatMoney(focus ? focus.value : total, "ILS", { decimals: 0 })}</span>
        {focus && total > 0 ? <span className="num text-xs text-ink-3">{Math.round((focus.value / total) * 100)}%</span> : null}
      </div>
    </div>
  );
}

export interface CashflowBar {
  key: string;
  label: string;
  income: number;
  [category: string]: number | string;
}

/** Income bar beside an expense bar stacked by category; optional net line reference. */
export function CashflowBars({ data, categories, budgetLine }: { data: CashflowBar[]; categories: { id: string; name: string; color: string }[]; budgetLine?: number | null }) {
  const { hidden } = usePrivacy();
  if (!data.length) return null;
  return (
    <div className={`h-[260px] ${hidden ? "privacy-blur" : ""}`} role="img" aria-label="הכנסות מול הוצאות לפי תקופה">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" reversed tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: INK3 }} minTickGap={8} />
          <YAxis orientation="right" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: INK3 }} tickFormatter={compact} width={44} />
          <Tooltip
            cursor={{ fill: "#20241f", fillOpacity: 0.04 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0]!.payload as CashflowBar;
              const exp = categories.reduce((a, c) => a + Number(row[c.id] ?? 0), 0);
              const top = categories
                .map((c) => ({ c, v: Number(row[c.id] ?? 0) }))
                .filter((x) => x.v > 0)
                .sort((a, b) => b.v - a.v)
                .slice(0, 4);
              return (
                <TooltipBox
                  title={row.label}
                  rows={[
                    { label: "הכנסות", value: formatMoney(row.income, "ILS", { decimals: 0 }), color: "#437742" },
                    { label: "הוצאות", value: formatMoney(exp, "ILS", { decimals: 0 }), color: "#20241f" },
                    ...top.map((t) => ({ label: `· ${t.c.name}`, value: formatMoney(t.v, "ILS", { decimals: 0 }), color: t.c.color })),
                    { label: "נטו", value: formatMoney(row.income - exp, "ILS", { decimals: 0, signed: true }) },
                  ]}
                />
              );
            }}
          />
          {budgetLine ? <ReferenceLine y={budgetLine} stroke="#20241f" strokeDasharray="3 3" strokeOpacity={0.4} label={{ value: "תקציב", position: "insideTopLeft", fontSize: 10, fill: INK3 }} /> : null}
          <Bar dataKey="income" fill="#437742" radius={[4, 4, 0, 0]} maxBarSize={22} name="הכנסות" />
          {categories.map((c, i) => (
            <Bar key={c.id} dataKey={c.id} stackId="exp" fill={c.color} stroke="#fff" strokeWidth={1} maxBarSize={22} name={c.name} radius={i === categories.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface ScenarioPoint {
  month: number;
  label: string;
  conservative: number;
  baseline: number;
  optimistic: number;
  contributed: number;
}

export function ScenarioChart({ data, target }: { data: ScenarioPoint[]; target?: number | null }) {
  const { hidden } = usePrivacy();
  const lines = [
    { key: "optimistic", name: "אופטימי", color: "#257DE0", dash: "5 4" },
    { key: "baseline", name: "בסיס", color: "#437742", dash: undefined },
    { key: "conservative", name: "שמרני", color: "#F47230", dash: "2 3" },
    { key: "contributed", name: "הפקדות בלבד", color: "#8a8f86", dash: "1 4" },
  ] as const;
  return (
    <div>
      <div className={`h-[280px] ${hidden ? "privacy-blur" : ""}`} role="img" aria-label="תחזית חיסכון בשלושה תרחישים">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" reversed tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: INK3 }} minTickGap={24} />
            <YAxis orientation="right" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: INK3 }} tickFormatter={compact} width={48} />
            <Tooltip
              cursor={{ stroke: "#20241f", strokeOpacity: 0.25 }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <TooltipBox
                    title={(payload[0]!.payload as ScenarioPoint).label}
                    rows={lines.map((l) => ({ label: l.name, value: formatMoney(Number((payload[0]!.payload as ScenarioPoint)[l.key]), "ILS", { decimals: 0 }), color: l.color }))}
                  />
                ) : null
              }
            />
            {target ? <ReferenceLine y={target} stroke="#20241f" strokeDasharray="4 4" strokeOpacity={0.45} label={{ value: "יעד", position: "insideTopLeft", fontSize: 11, fill: INK3 }} /> : null}
            {lines.map((l) => (
              <Line key={l.key} type="monotone" dataKey={l.key} name={l.name} stroke={l.color} strokeWidth={2} strokeDasharray={l.dash} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2" aria-label="מקרא">
        {lines.map((l) => (
          <li key={l.key} className="flex items-center gap-1.5">
            <svg width="18" height="6" aria-hidden>
              <line x1="0" y1="3" x2="18" y2="3" stroke={l.color} strokeWidth="2" strokeDasharray={l.dash} />
            </svg>
            {l.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Simple horizontal bars (weekday spending, merchants, allocation). Values labeled — no color-only meaning. */
export function HBars({ data, color = "#437742", format = (v: number) => formatMoney(v, "ILS", { decimals: 0 }) }: { data: { label: string; value: number; color?: string; sub?: string }[]; color?: string; format?: (v: number) => string }) {
  const { hidden } = usePrivacy();
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li key={d.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-ink-2">
              {d.label}
              {d.sub ? <span className="ms-1.5 text-xs text-ink-3">{d.sub}</span> : null}
            </span>
            <span className={`num font-medium ${hidden ? "privacy-blur" : ""}`}>{format(d.value)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-mist">
            <div className="h-full rounded-full" style={{ width: `${(d.value / max) * 100}%`, background: d.color ?? color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
