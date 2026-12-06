/**
 * Calendar helpers. All reporting uses the user's local calendar day in
 * Asia/Jerusalem; weeks start on Sunday as in Israel.
 */
export const TIME_ZONE = "Asia/Jerusalem";

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

export function localDate(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return dayFmt.format(d);
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return formatDay(d);
}

export function addMonths(day: string, n: number): string {
  const d = parseDay(day);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return formatDay(target);
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function endOfMonth(day: string): string {
  const d = parseDay(startOfMonth(day));
  return formatDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
}

export function daysInMonth(day: string): number {
  return Number(endOfMonth(day).slice(8, 10));
}

export function daysBetween(start: string, end: string): number {
  return Math.round((parseDay(end).getTime() - parseDay(start).getTime()) / 86_400_000);
}

export function monthsBetween(start: string, end: string): number {
  const a = parseDay(start);
  const b = parseDay(end);
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) months -= 1;
  return months;
}

export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export type PeriodKey = "day" | "week" | "month" | "quarter" | "year" | "all" | "custom";

export interface DateRange {
  start: string;
  end: string;
}

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  day: "יום",
  week: "שבוע",
  month: "חודש",
  quarter: "רבעון",
  year: "שנה",
  all: "כל התקופה",
  custom: "טווח מותאם",
};

export function resolvePeriod(key: PeriodKey, today: string, opts: { custom?: DateRange; earliest?: string } = {}): DateRange {
  switch (key) {
    case "day":
      return { start: today, end: today };
    case "week": {
      const dow = parseDay(today).getUTCDay(); // 0 = Sunday
      return { start: addDays(today, -dow), end: addDays(today, 6 - dow) };
    }
    case "month":
      return { start: startOfMonth(today), end: endOfMonth(today) };
    case "quarter": {
      const d = parseDay(today);
      const qStartMonth = Math.floor(d.getUTCMonth() / 3) * 3;
      const start = formatDay(new Date(Date.UTC(d.getUTCFullYear(), qStartMonth, 1)));
      return { start, end: endOfMonth(addMonths(start, 2)) };
    }
    case "year":
      return { start: `${today.slice(0, 4)}-01-01`, end: `${today.slice(0, 4)}-12-31` };
    case "all":
      return { start: opts.earliest ?? addMonths(today, -12), end: today };
    case "custom":
      if (!opts.custom || opts.custom.start > opts.custom.end) return { start: startOfMonth(today), end: today };
      return opts.custom;
  }
}

/** The equivalent preceding period (calendar-aligned for month/quarter/year). */
export function previousPeriod(key: PeriodKey, range: DateRange): DateRange {
  switch (key) {
    case "month":
      return { start: addMonths(range.start, -1), end: endOfMonth(addMonths(range.start, -1)) };
    case "quarter":
      return { start: addMonths(range.start, -3), end: endOfMonth(addMonths(range.start, -1)) };
    case "year":
      return { start: addMonths(range.start, -12), end: addDays(range.start, -1) };
    default: {
      const len = daysBetween(range.start, range.end) + 1;
      return { start: addDays(range.start, -len), end: addDays(range.start, -1) };
    }
  }
}

export function inRange(day: string, range: DateRange): boolean {
  return day >= range.start && day <= range.end;
}

export type Granularity = "day" | "week" | "month";

export function pickGranularity(range: DateRange): Granularity {
  const len = daysBetween(range.start, range.end) + 1;
  if (len <= 35) return "day";
  if (len <= 120) return "week";
  return "month";
}

export function bucketKey(day: string, g: Granularity): string {
  if (g === "day") return day;
  if (g === "month") return day.slice(0, 7);
  const dow = parseDay(day).getUTCDay();
  return addDays(day, -dow);
}

export function bucketKeys(range: DateRange, g: Granularity): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const d of eachDay(range.start, range.end)) {
    const k = bucketKey(d, g);
    if (!seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

const monthNames = ["ינו׳", "פבר׳", "מרץ", "אפר׳", "מאי", "יוני", "יולי", "אוג׳", "ספט׳", "אוק׳", "נוב׳", "דצמ׳"];
export const MONTHS_FULL = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

export function bucketLabel(key: string, g: Granularity): string {
  if (g === "month") return `${monthNames[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`;
  const [, m, d] = key.split("-");
  return `${Number(d)}.${Number(m)}`;
}

export function hebrewDate(day: string, withYear = false): string {
  const [y, m, d] = day.split("-");
  return `${Number(d)} ב${MONTHS_FULL[Number(m) - 1]}${withYear ? ` ${y}` : ""}`;
}

export const WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
