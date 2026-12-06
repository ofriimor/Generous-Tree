"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { addTransaction, reconcileAccount, saveAccount } from "@/app/actions";
import { Sheet, useToast } from "@/components/ui/feedback";
import { CategoryBadge } from "@/components/ui/icon";
import { AmountInput, Chip } from "@/components/ui/inputs";
import { Button, Field, Input, Segmented, Select, cn } from "@/components/ui/primitives";
import type { ShellAccount, ShellCategory } from "./app-shell";

export type QuickAddTab = "expense" | "income" | "investment" | "transfer" | "adjust";

const METHODS = [
  { v: "apple_pay", l: "Apple Pay" },
  { v: "credit_card", l: "אשראי" },
  { v: "bit", l: "ביט" },
  { v: "debit_card", l: "כרטיס חיוב" },
  { v: "cash", l: "מזומן" },
  { v: "bank_transfer", l: "העברה" },
] as const;

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function defaultAccountFor(method: string, accounts: ShellAccount[]) {
  const by = (t: string) => accounts.find((a) => a.type === t);
  if (method === "credit_card" || method === "apple_pay") return by("credit_card") ?? by("checking");
  if (method === "cash") return by("cash") ?? by("checking");
  return by("checking") ?? accounts[0];
}

export function QuickAdd({ open, onClose, initialTab, accounts, categories }: { open: boolean; onClose: () => void; initialTab: QuickAddTab; accounts: ShellAccount[]; categories: ShellCategory[] }) {
  const [tab, setTab] = useState<QuickAddTab>(initialTab);
  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);
  return (
    <Sheet open={open} onClose={onClose} title="הוספת פעולה">
      <Segmented
        label="סוג פעולה"
        size="sm"
        className="mb-5 w-full"
        value={tab}
        onChange={setTab}
        options={[
          { value: "expense", label: "הוצאה" },
          { value: "income", label: "הכנסה" },
          { value: "investment", label: "השקעה" },
          { value: "transfer", label: "העברה" },
          { value: "adjust", label: "עדכון יתרה" },
        ]}
      />
      {tab === "expense" || tab === "income" ? <CashForm key={tab} kind={tab} accounts={accounts} categories={categories} onDone={onClose} /> : null}
      {tab === "investment" ? <InvestmentForm accounts={accounts} onDone={onClose} /> : null}
      {tab === "transfer" ? <TransferForm accounts={accounts} onDone={onClose} /> : null}
      {tab === "adjust" ? <AdjustForm accounts={accounts} onDone={onClose} /> : null}
    </Sheet>
  );
}

function useSubmit(onDone: () => void) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();
  const submit = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) return setError(res.error ?? "שגיאה");
      toast(success);
      router.refresh();
      onDone();
    });
  return { pending, error, submit };
}

function CashForm({ kind, accounts, categories, onDone }: { kind: "expense" | "income"; accounts: ShellAccount[]; categories: ShellCategory[]; onDone: () => void }) {
  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  const [method, setMethod] = useState<string>(kind === "expense" ? "apple_pay" : "bank_transfer");
  const [accountId, setAccountId] = useState(defaultAccountFor(method, accounts)?.id ?? "");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [date, setDate] = useState(nowLocal());
  const [notes, setNotes] = useState("");
  const { pending, error, submit } = useSubmit(onDone);
  const cats = useMemo(() => categories.filter((c) => c.kind === kind && !c.parentId), [categories, kind]);
  const isBit = method === "bit";

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit(
          () =>
            addTransaction({
              kind,
              amount,
              occurredAt: new Date(date).toISOString(),
              merchant: merchant || null,
              notes: notes || null,
              categoryId,
              paymentMethod: method as never,
              accountId,
            }),
          kind === "expense" ? "ההוצאה נרשמה" : "ההכנסה נרשמה",
        );
      }}
    >
      <AmountInput large autoFocus ariaLabel="סכום" value={amount} onChange={setAmount} />
      {kind === "expense" ? (
        <div className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {METHODS.map((m) => (
            <Chip
              key={m.v}
              selected={method === m.v}
              className="min-h-10 shrink-0 px-3 py-1.5 text-sm"
              onClick={() => {
                setMethod(m.v);
                setAccountId(defaultAccountFor(m.v, accounts)?.id ?? accountId);
              }}
            >
              {m.l}
            </Chip>
          ))}
        </div>
      ) : null}
      <Field label={kind === "income" ? "ממי / מקור" : isBit ? "למי שילמת" : "איפה"} htmlFor="qa-merchant">
        <Input id="qa-merchant" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder={isBit ? "שם הנמען" : kind === "income" ? "למשל: משכורת" : "שם בית העסק"} maxLength={120} />
      </Field>
      <div>
        <p className="mb-2 text-sm font-medium text-ink-2">קטגוריה</p>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
          <button
            type="button"
            onClick={() => setCategoryId(null)}
            aria-pressed={categoryId === null}
            className={cn("flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center text-[11.5px] leading-tight", categoryId === null ? "bg-green-soft font-medium text-green-deep" : "bg-white text-ink-3")}
          >
            <span className="flex size-8 items-center justify-center rounded-xl bg-cream text-green">
              <Sparkles className="size-4" />
            </span>
            זיהוי אוטומטי
          </button>
          {cats.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={categoryId === c.id}
              onClick={() => setCategoryId(c.id)}
              className={cn("flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center text-[11.5px] leading-tight", categoryId === c.id ? "bg-white font-medium text-ink ring-2 ring-green" : "bg-white text-ink-3")}
            >
              <CategoryBadge icon={c.icon} color={c.color} size="sm" />
              <span className="line-clamp-2">{c.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={kind === "income" ? "לחשבון" : "מחשבון"} htmlFor="qa-acc">
          <Select id="qa-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts
              .filter((a) => a.type !== "brokerage" && a.type !== "pension" && a.type !== "education_fund")
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="מתי" htmlFor="qa-date">
          <Input id="qa-date" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" />
        </Field>
      </div>
      <Field label="הערה (לא חובה)" htmlFor="qa-notes">
        <Input id="qa-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-clay-ink">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!amount || !accountId}>
        שמירה
      </Button>
    </form>
  );
}

function InvestmentForm({ accounts, onDone }: { accounts: ShellAccount[]; onDone: () => void }) {
  const brokers = accounts.filter((a) => a.type === "brokerage");
  const [kind, setKind] = useState<"investment_buy" | "investment_sell" | "investment_opening" | "dividend" | "investment_fee" | "stock_split">("investment_buy");
  const [symbol, setSymbol] = useState("");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [fxRate, setFxRate] = useState("");
  const [brokerId, setBrokerId] = useState(brokers[0]?.id ?? "");
  const [fundingId, setFundingId] = useState(brokers[0]?.id ?? "");
  const [date, setDate] = useState(nowLocal().slice(0, 10));
  const [splitTo, setSplitTo] = useState("2");
  const [newBroker, setNewBroker] = useState("");
  const { pending, error, submit } = useSubmit(onDone);
  const router = useRouter();
  const [creating, startCreate] = useTransition();

  if (!brokers.length) {
    return (
      <div className="space-y-4">
        <p className="text-[15px] leading-relaxed text-ink-2">כדי לתעד השקעות צריך קודם חשבון השקעות (למשל: בית ההשקעות או האפליקציה שבה המניות מוחזקות).</p>
        <Field label="שם החשבון" htmlFor="new-broker">
          <Input id="new-broker" value={newBroker} onChange={(e) => setNewBroker(e.target.value)} placeholder="למשל: אינטראקטיב / בלינק" />
        </Field>
        <Field label="מטבע החשבון">
          <Segmented label="מטבע" value={currency} onChange={setCurrency} options={[{ value: "USD", label: "דולר" }, { value: "ILS", label: "שקל" }]} />
        </Field>
        <Button
          className="w-full"
          size="lg"
          loading={creating}
          disabled={!newBroker.trim()}
          onClick={() =>
            startCreate(async () => {
              const res = await saveAccount({ name: newBroker, type: "brokerage", currency });
              if (res.ok) router.refresh();
            })
          }
        >
          יצירת חשבון השקעות
        </Button>
      </div>
    );
  }

  const needsSecurity = kind !== "investment_fee" && kind !== "dividend";
  const total = Number(qty || 0) * Number(price || 0) + (kind === "investment_sell" ? -Number(fee || 0) : Number(fee || 0));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const occurredAt = new Date(`${date}T16:00:00`).toISOString();
        submit(
          () =>
            addTransaction({
              kind,
              currency,
              fxRate: fxRate || undefined,
              occurredAt,
              accountId: kind === "investment_opening" || kind === "stock_split" ? null : fundingId || brokerId,
              counterAccountId: brokerId,
              amount: kind === "dividend" || kind === "investment_fee" ? amount : undefined,
              merchant: kind === "dividend" ? `${symbol || ""} דיבידנד`.trim() : null,
              investment:
                kind === "dividend"
                  ? { symbol, quantity: "0", price: "0", fee: "0" }
                  : needsSecurity
                    ? { symbol, quantity: kind === "stock_split" ? "0" : qty, price: kind === "stock_split" ? "0" : price, fee: fee || "0", splitFrom: kind === "stock_split" ? "1" : undefined, splitTo: kind === "stock_split" ? splitTo : undefined }
                    : null,
            }),
          "הפעולה נרשמה",
        );
      }}
    >
      <Select aria-label="סוג פעולה" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
        <option value="investment_buy">קנייה</option>
        <option value="investment_sell">מכירה</option>
        <option value="investment_opening">החזקה קיימת (לפני ההצטרפות)</option>
        <option value="dividend">דיבידנד</option>
        <option value="investment_fee">עמלה / דמי ניהול</option>
        <option value="stock_split">פיצול מניה</option>
      </Select>
      {kind === "investment_opening" ? <p className="rounded-2xl bg-blue-soft p-3 text-sm leading-relaxed text-blue-ink">החזקה קיימת נרשמת כנכס פתיחה — היא לא מורידה כסף מהעו״ש ולא נחשבת הוצאה.</p> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="חשבון השקעות" htmlFor="inv-broker">
          <Select id="inv-broker" value={brokerId} onChange={(e) => setBrokerId(e.target.value)}>
            {brokers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="תאריך" htmlFor="inv-date">
          <Input id="inv-date" type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {needsSecurity || kind === "dividend" ? (
        <Field label="סימול (Ticker)" htmlFor="inv-sym">
          <Input id="inv-sym" dir="ltr" className="text-end uppercase" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="VOO" maxLength={20} />
        </Field>
      ) : null}
      {kind === "stock_split" ? (
        <Field label="יחס פיצול (מניה אחת הופכת ל…)" htmlFor="inv-split">
          <Input id="inv-split" dir="ltr" inputMode="decimal" value={splitTo} onChange={(e) => setSplitTo(e.target.value)} />
        </Field>
      ) : needsSecurity ? (
        <div className="grid grid-cols-3 gap-3">
          <Field label="כמות" htmlFor="inv-qty">
            <Input id="inv-qty" dir="ltr" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="1.5" />
          </Field>
          <Field label="מחיר ליחידה" htmlFor="inv-price">
            <Input id="inv-price" dir="ltr" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label="עמלה" htmlFor="inv-fee">
            <Input id="inv-fee" dir="ltr" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" />
          </Field>
        </div>
      ) : (
        <AmountInput ariaLabel="סכום" currency={currency === "USD" ? "$" : "₪"} value={amount} onChange={setAmount} />
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="מטבע">
          <Segmented label="מטבע" size="sm" value={currency} onChange={setCurrency} options={[{ value: "USD", label: "$" }, { value: "ILS", label: "₪" }, { value: "EUR", label: "€" }]} />
        </Field>
        {currency !== "ILS" ? (
          <Field label="שער (לא חובה)" htmlFor="inv-fx" hint="ריק = שער בנק ישראל">
            <Input id="inv-fx" dir="ltr" inputMode="decimal" value={fxRate} onChange={(e) => setFxRate(e.target.value)} placeholder="3.70" />
          </Field>
        ) : null}
      </div>
      {kind === "investment_buy" || kind === "investment_sell" || kind === "dividend" || kind === "investment_fee" ? (
        <Field label={kind === "investment_buy" || kind === "investment_fee" ? "הכסף יצא מ…" : "הכסף נכנס ל…"} htmlFor="inv-fund">
          <Select id="inv-fund" value={fundingId} onChange={(e) => setFundingId(e.target.value)}>
            {accounts
              .filter((a) => ["brokerage", "checking", "savings"].includes(a.type))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.type === "brokerage" ? " (מזומן בתיק)" : ""}
                </option>
              ))}
          </Select>
        </Field>
      ) : null}
      {needsSecurity && kind !== "stock_split" && total > 0 ? (
        <p className="text-sm text-ink-3">
          סך הכול: <span className="num font-medium text-ink">{total.toLocaleString("he-IL", { maximumFractionDigits: 2 })}</span> {currency}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-clay-ink">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        שמירה
      </Button>
    </form>
  );
}

function TransferForm({ accounts, onDone }: { accounts: ShellAccount[]; onDone: () => void }) {
  const usable = accounts.filter((a) => a.type !== "pension");
  const [from, setFrom] = useState(usable.find((a) => a.type === "checking")?.id ?? usable[0]?.id ?? "");
  const [to, setTo] = useState(usable.find((a) => a.id !== from)?.id ?? "");
  const [amount, setAmount] = useState("");
  const [counter, setCounter] = useState("");
  const [date, setDate] = useState(nowLocal());
  const { pending, error, submit } = useSubmit(onDone);
  const fromAcc = usable.find((a) => a.id === from);
  const toAcc = usable.find((a) => a.id === to);
  const cross = fromAcc && toAcc && fromAcc.currency !== toAcc.currency;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit(
          () =>
            addTransaction({ kind: "transfer", amount, currency: fromAcc?.currency ?? "ILS", occurredAt: new Date(date).toISOString(), accountId: from, counterAccountId: to, counterAmount: cross ? counter : null, merchant: toAcc?.type === "credit_card" ? "חיוב כרטיס אשראי" : `העברה ל${toAcc?.name ?? ""}` }),
          "ההעברה נרשמה",
        );
      }}
    >
      <p className="rounded-2xl bg-blue-soft p-3 text-sm leading-relaxed text-blue-ink">העברה בין חשבונות שלך (כולל תשלום חיוב כרטיס אשראי או הפקדה לתיק) לא נחשבת הוצאה או הכנסה.</p>
      <AmountInput large autoFocus ariaLabel="סכום" value={amount} onChange={setAmount} currency={fromAcc?.currency === "USD" ? "$" : "₪"} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="מחשבון" htmlFor="tr-from">
          <Select id="tr-from" value={from} onChange={(e) => setFrom(e.target.value)}>
            {usable.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="לחשבון" htmlFor="tr-to">
          <Select id="tr-to" value={to} onChange={(e) => setTo(e.target.value)}>
            {usable
              .filter((a) => a.id !== from)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </Select>
        </Field>
      </div>
      {cross ? (
        <Field label={`הסכום שהתקבל (${toAcc?.currency})`} htmlFor="tr-counter">
          <AmountInput id="tr-counter" value={counter} onChange={setCounter} currency={toAcc?.currency === "USD" ? "$" : toAcc?.currency ?? ""} />
        </Field>
      ) : null}
      <Field label="מתי" htmlFor="tr-date">
        <Input id="tr-date" type="datetime-local" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-clay-ink">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!amount || !from || !to || (cross && !counter)}>
        שמירה
      </Button>
    </form>
  );
}

function AdjustForm({ accounts, onDone }: { accounts: ShellAccount[]; onDone: () => void }) {
  const [accountId, setAccountId] = useState(accounts.find((a) => a.type === "checking")?.id ?? accounts[0]?.id ?? "");
  const [value, setValue] = useState("");
  const { pending, error, submit } = useSubmit(onDone);
  const acc = accounts.find((a) => a.id === accountId);
  const liability = acc && ["credit_card", "loan", "other_liability"].includes(acc.type);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => reconcileAccount(accountId, value), "היתרה עודכנה");
      }}
    >
      <p className="text-[15px] leading-relaxed text-ink-2">מזינים את היתרה האמיתית כפי שהיא מופיעה בבנק. ההפרש יירשם כ״עדכון יתרה״ שקוף — לא כהוצאה ולא כהכנסה.</p>
      <Field label="חשבון" htmlFor="adj-acc">
        <Select id="adj-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={liability ? "סכום החוב הנוכחי" : "היתרה הנוכחית"} htmlFor="adj-val" hint={!liability ? "יתרה במינוס? אפשר להזין מינוס לפני הסכום" : undefined}>
        <AmountInput id="adj-val" large value={value} onChange={setValue} currency={acc?.currency === "USD" ? "$" : "₪"} />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-clay-ink">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!value}>
        עדכון יתרה
      </Button>
    </form>
  );
}
