import "server-only";
import { addMonths, localDate, startOfMonth } from "@/lib/domain/periods";
import { DEFAULT_CATEGORIES } from "@/lib/domain/defaults";
import { D, toMoneyString } from "@/lib/money";
import type { AppContext } from "./session";
import { completeOnboarding } from "./services/onboarding";
import { recordTransaction, type TxInput } from "./services/transactions";

/**
 * SYNTHETIC DEMO DATA — every value below is invented for demonstration and
 * is labeled as such in the UI. It is generated through the same services
 * real users go through, so the ledger stays balanced.
 *
 * Note: purchase prices and exchange rates here are part of the synthetic
 * transactions the demo persona "entered". Market prices are NOT invented:
 * holdings are valued by the market-data provider when configured, and at
 * cost (clearly flagged) otherwise.
 */

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seedDemo(ctx: AppContext) {
  const rand = rng(20261206);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)]!;
  const between = (a: number, b: number) => a + rand() * (b - a);
  const now = new Date();
  const today = localDate(now);
  const start = startOfMonth(addMonths(today, -5));
  const at = (day: string, hour = 12) => `${day}T${String(hour).padStart(2, "0")}:${String(Math.floor(rand() * 59)).padStart(2, "0")}:00+02:00`;

  await completeOnboarding(
    ctx,
    {
      displayName: "דנה",
      age: 31,
      employment: "employee",
      preferredCurrency: "ILS",
      grammaticalGender: "f",
      situation: "stable",
      improvementAreas: ["save_more", "invest"],
      income: { salary: "16800", freelance: "0", isVariable: false, expectedChange: "same" },
      expenses: { housing: "5200", utilities: "650", groceries: "1900", transport: "450", restaurants: "1100", shopping: "500", entertainment: "500", subscriptions: "210", health: "200" },
      categories: DEFAULT_CATEGORIES.map((c) => ({ name: c.name, icon: c.icon, color: c.color, kind: c.kind, isEssential: c.isEssential, expenseField: c.expenseField, subcategories: [] })),
      assets: { checking: "18000", savings: "22000", emergencyFund: "15000", pension: "182000", educationFund: "46000", creditCard: "0" },
      goals: [
        { name: "קרן חירום", icon: "shield", targetAmount: "40000", horizon: "1y", priority: "high" },
        { name: "חופשה ביפן", icon: "plane", targetAmount: "18000", horizon: "1y", priority: "medium" },
        { name: "הון עצמי לדירה", icon: "home", targetAmount: "300000", horizon: "5y", priority: "high" },
      ],
      personality: { riskTolerance: 3, knowledge: 3, spendingStyle: "balanced", stress: 2, savingDiscipline: 3, investmentExperience: "some", enjoyVsSave: 55 },
    },
    { at: `${start}T08:00:00+02:00` },
  );

  const accounts = await ctx.store.listAccounts();
  const cats = await ctx.store.listCategories();
  const cat = (name: string) => cats.find((c) => c.name === name)?.id ?? null;
  const checking = accounts.find((a) => a.type === "checking")!;
  const card = accounts.find((a) => a.type === "credit_card")!;
  const savings = accounts.find((a) => a.name === "חיסכון")!;
  const broker = { id: crypto.randomUUID(), userId: ctx.userId, name: "תיק השקעות (הדגמה)", type: "brokerage" as const, currency: "USD", isArchived: false, createdAt: `${start}T09:00:00+02:00` };
  await ctx.store.saveAccount(broker);

  const add = async (input: TxInput) => {
    if (input.occurredAt > now.toISOString()) return;
    await recordTransaction(ctx, input, {});
  };

  // An investment that existed before joining: no effect on checking.
  await add({ kind: "investment_opening", currency: "USD", fxRate: "3.71", occurredAt: `${start}T09:30:00+02:00`, counterAccountId: broker.id, investment: { symbol: "QQQ", name: "Invesco QQQ Trust", quantity: "8", price: "468.20", fee: "0" } });

  const cardSpend = new Map<string, number>();
  for (let m = 0; m < 6; m++) {
    const month = addMonths(start, m);
    const ym = month.slice(0, 7);
    const day = (d: number) => `${ym}-${String(d).padStart(2, "0")}`;
    const fx = (3.62 + rand() * 0.14).toFixed(4);

    const spend = async (d: number, amount: number, merchant: string, category: string, method: "credit_card" | "apple_pay" | "bit" | "debit_card" = "credit_card", hour = 13) => {
      const onCard = method === "credit_card" || method === "apple_pay";
      const occurredAt = at(day(d), hour);
      if (occurredAt > now.toISOString()) return;
      await add({ kind: "expense", amount: amount.toFixed(2), currency: "ILS", occurredAt, merchant, categoryId: cat(category), paymentMethod: method, accountId: onCard ? card.id : checking.id });
      if (onCard) cardSpend.set(ym, (cardSpend.get(ym) ?? 0) + Number(amount.toFixed(2)));
    };

    await add({ kind: "expense", amount: "5200", occurredAt: at(day(1), 7), merchant: "שכר דירה — בעל הבית", categoryId: cat("מגורים"), paymentMethod: "standing_order", accountId: checking.id });
    await add({ kind: "income", amount: "16800", occurredAt: at(day(10), 6), merchant: "משכורת — חברת הדגמה בע״מ", categoryId: cat("משכורת"), paymentMethod: "bank_transfer", accountId: checking.id });
    if (m > 0) {
      const prevYm = addMonths(start, m - 1).slice(0, 7);
      const due = cardSpend.get(prevYm) ?? 0;
      if (due > 0) await add({ kind: "transfer", amount: due.toFixed(2), occurredAt: at(day(10), 8), merchant: "חיוב כרטיס אשראי", accountId: checking.id, counterAccountId: card.id, notes: `חיוב חודש ${prevYm}` });
    }
    await add({ kind: "transfer", amount: "1500", occurredAt: at(day(12), 9), merchant: "הפקדה לחיסכון", accountId: checking.id, counterAccountId: savings.id });

    // Bills & subscriptions.
    await spend(3, 119.9, "בזק בינלאומי", "חשבונות", "credit_card", 9);
    if (m % 2 === 0) await spend(18, between(380, 470), "חברת החשמל", "חשבונות", "credit_card", 9);
    if (m % 2 === 1) await spend(21, between(130, 175), "תאגיד מים", "חשבונות", "credit_card", 9);
    await spend(5, m >= 4 ? 59.9 : 54.9, "Netflix.com", "מנויים", "credit_card", 3);
    await spend(8, 21.9, "Spotify", "מנויים", "credit_card", 3);
    await spend(15, 11.9, "Apple.com/bill iCloud", "מנויים", "credit_card", 3);
    await spend(2, 249, "הולמס פלייס", "מנויים", "credit_card", 7);

    // Everyday spending.
    for (let i = 0; i < 6; i++) await spend(2 + i * 5, between(160, 520), pick(["שופרסל דיל", "רמי לוי", "ויקטורי", "יוחננוף"]), "סופר וקניות לבית", pick(["apple_pay", "credit_card"]), 18);
    const woltCount = m === 2 ? 9 : 4 + Math.floor(rand() * 3);
    for (let i = 0; i < woltCount; i++) await spend(1 + Math.floor(rand() * 27), between(58, 145), "Wolt", "אוכל ומסעדות", "apple_pay", 20);
    for (let i = 0; i < 5; i++) await spend(1 + Math.floor(rand() * 27), between(28, 52), pick(["ארומה", "קופיקס", "קפה לנדוור"]), "אוכל ומסעדות", "apple_pay", 9);
    for (let i = 0; i < 2; i++) await spend(1 + Math.floor(rand() * 27), between(180, 420), pick(["מסעדת הדגמה", "ג׳פניקה", "בורגרס בר"]), "אוכל ומסעדות", "credit_card", 21);
    await spend(4, 100, "רב-קו טעינה", "תחבורה", "apple_pay", 8);
    await spend(19, 100, "רב-קו טעינה", "תחבורה", "apple_pay", 8);
    if (rand() > 0.4) await spend(1 + Math.floor(rand() * 27), between(42, 95), "Gett", "תחבורה", "apple_pay", 23);
    for (let i = 0; i < 2; i++) await spend(1 + Math.floor(rand() * 27), between(70, 230), pick(["סינמה סיטי", "בר הדגמה", "זאפה"]), "בילויים", "credit_card", 22);
    if (rand() > 0.3) await spend(1 + Math.floor(rand() * 27), between(150, 460), pick(["ZARA", "קסטרו", "H&M"]), "בגדים ואופנה", "credit_card", 17);
    await spend(1 + Math.floor(rand() * 27), between(55, 190), "סופר-פארם", "בריאות", "apple_pay", 16);
    await spend(1 + Math.floor(rand() * 27), between(50, 180), "Bit — העברה לנועם", "מתנות", "bit", 19);
    if (m === 2) {
      await spend(6, 2380, "אל על", "טיולים וחופשות", "credit_card", 11);
      await spend(7, 1820, "Booking.com", "טיולים וחופשות", "credit_card", 11);
    }

    // Investing: monthly deposit to the (USD) brokerage and a purchase.
    const depositIls = m === 0 ? 18000 : 2000;
    const usd = depositIls / Number(fx);
    await add({ kind: "transfer", amount: depositIls.toFixed(2), occurredAt: at(day(13), 10), merchant: "הפקדה לתיק ההשקעות", accountId: checking.id, counterAccountId: broker.id, counterAmount: usd.toFixed(2) });
    const buy = async (symbol: string, name: string, qty: string, price: number) =>
      add({ kind: "investment_buy", currency: "USD", fxRate: fx, occurredAt: at(day(14), 17), accountId: broker.id, counterAccountId: broker.id, investment: { symbol, name, quantity: qty, price: price.toFixed(2), fee: "1.50" } });
    if (m === 0) {
      await buy("VOO", "Vanguard S&P 500 ETF", "5", 512.4);
      await buy("AAPL", "Apple Inc.", "6", 224.1);
      await buy("MSFT", "Microsoft Corporation", "2", 418.3);
    } else {
      await buy("VOO", "Vanguard S&P 500 ETF", "0.9", 515 + m * 6);
    }
    if (m === 3) await add({ kind: "dividend", amount: "9.85", currency: "USD", fxRate: fx, occurredAt: at(day(28), 16), accountId: broker.id, counterAccountId: broker.id, merchant: "VOO דיבידנד", investment: { symbol: "VOO", quantity: "0", price: "0", fee: "0" } });
  }

  // Leave one uncertain Apple Pay transaction for review, like a real automation would.
  const pending = `${today}T${String(Math.max(8, now.getHours() - 1)).padStart(2, "0")}:15:00+02:00`;
  if (pending <= now.toISOString()) {
    await recordTransaction(
      ctx,
      { kind: "expense", amount: "86.00", occurredAt: pending, merchant: "מאפיית השכונה", paymentMethod: "apple_pay", accountId: card.id, status: "draft" },
      { source: "apple_pay_shortcut", externalId: `demo-${today}` },
    );
  }

  // Emergency-fund progress and contributions as the persona set them.
  const goals = await ctx.store.listGoals();
  for (const g of goals) {
    if (g.name === "חופשה ביפן") await ctx.store.saveGoal({ ...g, allocatedAmount: "6500", monthlyContribution: g.monthlyContribution === "0" ? "900" : g.monthlyContribution, linkedAccountIds: [savings.id] });
    if (g.name === "הון עצמי לדירה") await ctx.store.saveGoal({ ...g, allocatedAmount: toMoneyString(D(15500)), linkedAccountIds: [savings.id] });
  }
}
