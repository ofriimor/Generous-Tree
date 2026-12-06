import { parseAmount } from "@/lib/money";

/**
 * Bank / credit-card statement CSV parsing (Israeli exports are often
 * semicolon- or tab-separated, in Hebrew, with dd/mm/yyyy dates).
 */

export interface CsvMapping {
  date: number;
  amount: number;
  merchant: number;
  dateFormat: "dmy" | "ymd" | "mdy";
  /** true: negative amounts are expenses (bank). false: positive amounts are expenses (credit card). */
  negativeIsExpense: boolean;
  hasHeader: boolean;
}

export interface CsvRow {
  index: number;
  date: string;
  amount: string;
  isExpense: boolean;
  merchant: string;
}

export function detectDelimiter(text: string): string {
  const firstLine = text.replace(/^﻿/, "").split(/\r?\n/)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0]![0];
}

export function splitCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const delim = detectDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

export function parseDate(s: string, fmt: CsvMapping["dateFormat"]): string | null {
  const parts = s.trim().split(/[./\-\s]/).filter(Boolean);
  if (parts.length < 3) return null;
  const [a, b, c] = parts as [string, string, string];
  let y: string, m: string, d: string;
  if (fmt === "ymd") [y, m, d] = [a, b, c];
  else if (fmt === "mdy") [m, d, y] = [a, b, c];
  else [d, m, y] = [a, b, c];
  if (y.length === 2) y = `20${y}`;
  const out = `${y.padStart(4, "0")}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const dt = new Date(`${out}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== out) return null;
  return out;
}

export function parseCsv(text: string, m: CsvMapping): CsvRow[] {
  const rows = splitCsv(text);
  const out: CsvRow[] = [];
  rows.slice(m.hasHeader ? 1 : 0).forEach((r, i) => {
    const date = parseDate(r[m.date] ?? "", m.dateFormat);
    const raw = (r[m.amount] ?? "").replace(/\s/g, "");
    let cleaned = raw.replace(/^\((.*)\)$/, "-$1");
    // "-123,40" / "1.234,50": comma is the decimal separator.
    if (/^-?[\d.]*\d,\d{1,2}$/.test(cleaned)) cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    const amt = parseAmount(cleaned);
    const merchant = (r[m.merchant] ?? "").slice(0, 120);
    if (!date || !amt || amt.isZero()) return;
    const isExpense = m.negativeIsExpense ? amt.lt(0) : amt.gt(0);
    out.push({ index: i, date, amount: amt.abs().toString(), isExpense, merchant });
  });
  return out;
}
