import { NextResponse, type NextRequest } from "next/server";
import { computePortfolio } from "@/lib/domain/portfolio";
import { TX_KIND_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/domain/defaults";
import { getContext } from "@/lib/server/session";
import { D } from "@/lib/money";

/** CSV export of the signed-in user's own data (transactions, portfolio, or everything as JSON). */
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Neutralize spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const type = req.nextUrl.searchParams.get("type") ?? "transactions";
  const [txs, accounts, categories] = await Promise.all([ctx.store.listTransactions(), ctx.store.listAccounts(), ctx.store.listCategories()]);
  const acc = new Map(accounts.map((a) => [a.id, a.name]));
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  await ctx.store.appendAudit({ action: "data.export", entity: "export", entityId: type, meta: {} });
  const stamp = new Date().toISOString().slice(0, 10);

  if (type === "all") {
    const [profile, goals, budgets, entries, rules] = await Promise.all([ctx.store.getProfile(), ctx.store.listGoals(), ctx.store.listBudgets(), ctx.store.listEntries(), ctx.store.listMerchantRules()]);
    return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), profile, accounts, categories, transactions: txs, ledgerEntries: entries, budgets, goals, merchantRules: rules }, null, 2), {
      headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="generous-tree-${stamp}.json"`, "cache-control": "no-store" },
    });
  }

  let rows: unknown[][];
  if (type === "portfolio") {
    const p = computePortfolio(txs);
    rows = [["חשבון", "סימול", "כמות", "עלות (₪)", "רווח ממומש (₪)", "דיבידנדים (₪)"]];
    for (const pos of p.positions.values()) rows.push([acc.get(pos.brokerageAccountId), pos.symbol, pos.quantity.toString(), pos.costBase.toFixed(2), pos.realizedBase.toFixed(2), pos.dividendsBase.toFixed(2)]);
  } else {
    rows = [["תאריך", "סוג", "סטטוס", "בית עסק", "סכום", "מטבע", "שער", "סכום בש״ח", "קטגוריה", "אמצעי תשלום", "חשבון", "חשבון יעד", "סימול", "כמות", "מחיר", "הערות", "מקור"]];
    for (const t of txs)
      rows.push([
        t.occurredAt,
        TX_KIND_LABELS[t.kind],
        t.status === "draft" ? "טיוטה" : "נרשם",
        t.merchant,
        t.amount,
        t.currency,
        t.fxRate,
        D(t.amount).times(t.fxRate).toFixed(2),
        t.categoryId ? cat.get(t.categoryId) : "",
        t.paymentMethod ? PAYMENT_METHOD_LABELS[t.paymentMethod] : "",
        t.accountId ? acc.get(t.accountId) : "",
        t.counterAccountId ? acc.get(t.counterAccountId) : "",
        t.investment?.symbol,
        t.investment?.quantity,
        t.investment?.price,
        t.notes,
        t.source,
      ]);
  }
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="generous-tree-${type}-${stamp}.csv"`, "cache-control": "no-store" },
  });
}
