import type { Metadata } from "next";
import { allocationBy } from "@/lib/domain/portfolio";
import { toMoneyString, D, ZERO, sum } from "@/lib/money";
import { requireOnboarded } from "@/lib/server/session";
import { loadFinance, loadPortfolio } from "@/lib/server/services/overview";
import { InvestmentsView } from "./investments-view";

export const metadata: Metadata = { title: "השקעות" };

export default async function InvestmentsPage() {
  const ctx = await requireOnboarded();
  const fin = await loadFinance(ctx);
  const pv = await loadPortfolio(ctx, fin);
  const s = pv.summary;
  const accountNames = new Map(fin.accounts.map((a) => [a.id, a.name]));
  const brokers = fin.accounts.filter((a) => a.type === "brokerage");
  const dims = ["holding", "type", "sector", "country", "currency", "account"] as const;
  const allocation = Object.fromEntries(dims.map((d) => [d, allocationBy(s, d, accountNames).map((x) => ({ key: x.key, label: x.label, value: x.valueBase.toNumber(), weight: x.weight.toNumber() }))]));

  // Educational signals (never buy/sell advice).
  const notes: { title: string; body: string }[] = [];
  const top = s.holdings[0];
  if (top && top.weight.gt(0.25) && top.security?.type !== "etf") notes.push({ title: "ריכוזיות", body: `${top.symbol} מהווה ${top.weight.times(100).toFixed(0)}% מהתיק. מניה בודדת עם משקל גבוה מגדילה את התנודתיות של כל התיק.` });
  const fx = allocation.currency!.filter((c) => c.key !== "ILS");
  const fxShare = fx.reduce((a, c) => a + c.weight, 0);
  if (fxShare > 0.5) notes.push({ title: "חשיפה למטבע חוץ", body: `כ-${Math.round(fxShare * 100)}% מהתיק במטבע חוץ. שינויים בשער הדולר משפיעים על השווי בשקלים — גם כשהמניות עצמן לא זזות.` });
  if (s.feesBase.gt(0) && s.costBase.gt(0)) notes.push({ title: "עמלות", body: `שילמת עד היום כ-${s.feesBase.toFixed(0)} ₪ בעמלות קנייה ומכירה (${s.feesBase.div(s.costBase).times(100).toFixed(2)}% מסכום ההשקעה).` });
  const etfs = s.holdings.filter((h) => h.security?.type === "etf").map((h) => h.symbol);
  if (etfs.includes("VOO") && etfs.includes("QQQ")) notes.push({ title: "חפיפה בין קרנות", body: "VOO ו-QQQ מחזיקות חלק גדול מאותן חברות טכנולוגיה גדולות, כך שהפיזור בפועל קטן ממה שנראה." });
  else if (s.holdings.length && s.holdings.every((h) => h.security?.type !== "etf" && h.security?.type !== "fund")) notes.push({ title: "פיזור", body: "כל ההחזקות הן מניות בודדות. קרנות מחקות מדד מפזרות את הסיכון על הרבה חברות." });

  return (
    <InvestmentsView
      demo={ctx.demo}
      marketConnected={pv.marketConnected}
      fxNote={[...pv.fxMeta.entries()].filter(([, m]) => m.stale).map(([c, m]) => `${c}: ${m.rate.toFixed(3)} (${m.source === "last_transaction" ? "שער אחרון שהוזן" : "שמור"} מ-${m.date})`)}
      summary={{
        value: toMoneyString(s.marketValueBase),
        cost: toMoneyString(s.costBase),
        unrealized: toMoneyString(s.unrealizedBase),
        unrealizedPct: s.costBase.isZero() ? "0" : s.unrealizedBase.div(s.costBase).toFixed(4),
        realized: toMoneyString(s.realizedBase),
        dividends: toMoneyString(s.dividendsBase),
        daily: toMoneyString(s.dailyChangeBase),
        dailyPct: s.marketValueBase.minus(s.dailyChangeBase).isZero() ? "0" : s.dailyChangeBase.div(s.marketValueBase.minus(s.dailyChangeBase)).toFixed(4),
        totalReturn: toMoneyString(s.totalReturnBase),
        totalReturnPct: s.totalReturnPct.toFixed(4),
        cash: toMoneyString(s.cashBase),
        missing: s.missingPrices,
      }}
      holdings={s.holdings.map((h) => ({
        key: h.key,
        symbol: h.symbol,
        name: h.security?.name ?? h.symbol,
        type: h.security?.type ?? null,
        currency: h.currency,
        quantity: h.quantity.toString(),
        avgPrice: h.avgPrice.toFixed(2),
        price: h.price?.toFixed(2) ?? null,
        priceAsOf: h.priceAsOf,
        value: toMoneyString(h.marketValueBase),
        cost: toMoneyString(h.costBase),
        unrealized: toMoneyString(h.unrealizedBase),
        unrealizedPct: h.unrealizedPct.toFixed(4),
        daily: h.dailyChangeBase ? toMoneyString(h.dailyChangeBase) : null,
        dailyPct: h.dailyChangePct?.toFixed(4) ?? null,
        weight: h.weight.toNumber(),
        hasPrice: h.hasPrice,
        account: accountNames.get(h.brokerageAccountId) ?? "",
      }))}
      allocation={allocation as never}
      notes={notes}
      brokers={brokers.map((b) => ({ id: b.id, name: b.name, currency: b.currency, cash: toMoneyString(fin.balances.get(b.id)?.cash ?? ZERO), holdings: toMoneyString(sum(s.holdings.filter((h) => h.brokerageAccountId === b.id).map((h) => h.marketValueBase))) }))}
      hasAny={s.holdings.length > 0 || D(s.realizedBase).abs().gt(0)}
    />
  );
}
