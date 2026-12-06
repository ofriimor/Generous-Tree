"use client";

import { ArrowLeftRight, CircleAlert, LineChart, Scale, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { editTransaction, removeTransaction } from "@/app/actions";
import { useShell } from "@/components/shell/app-shell";
import { Money, Sheet, useToast } from "@/components/ui/feedback";
import { CategoryBadge } from "@/components/ui/icon";
import { AmountInput } from "@/components/ui/inputs";
import { Badge, Button, Field, Input, cn } from "@/components/ui/primitives";
import { PAYMENT_METHOD_LABELS, TX_KIND_LABELS } from "@/lib/domain/defaults";
import { hebrewDate, localDate } from "@/lib/domain/periods";
import type { TxView } from "@/lib/view-types";

function KindIcon({ t }: { t: TxView }) {
  if (t.categoryIcon && t.categoryColor) return <CategoryBadge icon={t.categoryIcon} color={t.categoryColor} />;
  const Icon = t.kind === "transfer" ? ArrowLeftRight : t.kind === "balance_adjustment" ? Scale : t.symbol ? LineChart : CircleAlert;
  return (
    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[14px] bg-mist text-ink-3">
      <Icon className="size-5" strokeWidth={1.9} />
    </span>
  );
}

export function txTitle(t: TxView) {
  if (t.merchant) return t.merchant;
  if (t.symbol) return `${TX_KIND_LABELS[t.kind]} ${t.symbol}`;
  if (t.kind === "transfer") return `העברה${t.counterAccountName ? ` ל${t.counterAccountName}` : ""}`;
  return TX_KIND_LABELS[t.kind] ?? "פעולה";
}

export function TransactionRow({ t, onOpen, showDate = true }: { t: TxView; onOpen: (t: TxView) => void; showDate?: boolean }) {
  const needsReview = t.status === "draft" || (t.confidence !== null && t.confidence < 0.7 && t.method !== "manual") || (!t.categoryId && (t.kind === "expense" || t.kind === "income"));
  return (
    <li>
      <button type="button" onClick={() => onOpen(t)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-start transition-colors hover:bg-mist/50 focus-visible:bg-mist/50">
        <KindIcon t={t} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{txTitle(t)}</p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-ink-3">
            {needsReview ? <Badge tone="cream">{t.status === "draft" ? "ממתין לאישור" : "לבדיקה"}</Badge> : null}
            <span className="truncate">
              {[t.categoryName ?? (t.kind === "expense" || t.kind === "income" ? "ללא קטגוריה" : TX_KIND_LABELS[t.kind]), showDate ? hebrewDate(localDate(t.occurredAt)) : null, t.paymentMethod ? PAYMENT_METHOD_LABELS[t.paymentMethod] : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </p>
        </div>
        <div className="text-end">
          <Money
            value={t.direction === 0 ? t.amount : t.direction > 0 ? t.amount : `-${t.amount}`}
            currency={t.currency}
            className={cn("text-[15px] font-semibold", t.direction > 0 && "text-green-ink", t.status === "draft" && "text-ink-3")}
            signed={t.direction > 0}
          />
          {t.currency !== "ILS" ? <Money value={t.amountBase} className="block text-xs text-ink-3" /> : null}
        </div>
      </button>
    </li>
  );
}

export function TransactionList({ items, emptyText = "עוד אין פעולות", groupByDay = false }: { items: TxView[]; emptyText?: string; groupByDay?: boolean }) {
  const [open, setOpen] = useState<TxView | null>(null);
  const groups = useMemo(() => {
    if (!groupByDay) return [{ day: "", items }];
    const map = new Map<string, TxView[]>();
    for (const t of items) {
      const d = localDate(t.occurredAt);
      map.set(d, [...(map.get(d) ?? []), t]);
    }
    return [...map.entries()].map(([day, list]) => ({ day, items: list }));
  }, [items, groupByDay]);

  if (!items.length) return <p className="py-8 text-center text-sm text-ink-3">{emptyText}</p>;
  return (
    <>
      {groups.map((g) => (
        <div key={g.day || "all"}>
          {g.day ? <h3 className="sticky top-14 z-10 -mx-2 bg-card/95 px-2 pb-1 pt-3 text-[13px] font-medium text-ink-3 backdrop-blur lg:top-0">{hebrewDate(g.day, true)}</h3> : null}
          <ul className="-mx-2">
            {g.items.map((t) => (
              <TransactionRow key={t.id} t={t} onOpen={setOpen} showDate={!groupByDay} />
            ))}
          </ul>
        </div>
      ))}
      <TransactionSheet tx={open} onClose={() => setOpen(null)} />
    </>
  );
}

export function TransactionSheet({ tx, onClose }: { tx: TxView | null; onClose: () => void }) {
  return (
    <Sheet open={!!tx} onClose={onClose} title={tx ? txTitle(tx) : ""}>
      {tx ? <TxEditor key={tx.id} tx={tx} onClose={onClose} /> : null}
    </Sheet>
  );
}

function TxEditor({ tx, onClose }: { tx: TxView; onClose: () => void }) {
  const { categories } = useShell();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState(tx.categoryId);
  const [merchant, setMerchant] = useState(tx.merchant ?? "");
  const [amount, setAmount] = useState(tx.amount);
  const [notes, setNotes] = useState(tx.notes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editable = tx.kind === "expense" || tx.kind === "income" || tx.kind === "refund";
  const cats = categories.filter((c) => c.kind === (tx.kind === "income" ? "income" : "expense") && !c.parentId);
  const subs = categories.filter((c) => c.parentId && c.parentId === categoryId);
  const [subId, setSubId] = useState(tx.subcategoryId);

  const save = (status?: "posted") =>
    start(async () => {
      setError(null);
      const res = await editTransaction(tx.id, {
        ...(editable && categoryId !== tx.categoryId ? { categoryId, subcategoryId: subId } : {}),
        ...(editable && subId !== tx.subcategoryId && categoryId === tx.categoryId ? { categoryId, subcategoryId: subId } : {}),
        ...(merchant !== (tx.merchant ?? "") ? { merchant } : {}),
        ...(editable && amount !== tx.amount ? { amount } : {}),
        ...(notes !== (tx.notes ?? "") ? { notes } : {}),
        ...(status ? { status } : {}),
      });
      if (!res.ok) return setError(res.error);
      toast(status ? "הפעולה אושרה" : "נשמר");
      router.refresh();
      onClose();
    });

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-white p-5 text-center shadow-soft">
        <Money value={tx.amount} currency={tx.currency} className="text-[34px] font-bold tracking-tight" />
        {tx.currency !== "ILS" ? (
          <p className="text-sm text-ink-3">
            <Money value={tx.amountBase} /> בשער יום הפעולה
          </p>
        ) : null}
        <p className="mt-1 text-sm text-ink-3">
          {TX_KIND_LABELS[tx.kind]} · {hebrewDate(localDate(tx.occurredAt), true)} ·{" "}
          {new Date(tx.occurredAt).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jerusalem" })}
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          {tx.paymentMethod ? <Badge>{PAYMENT_METHOD_LABELS[tx.paymentMethod]}</Badge> : null}
          {tx.accountName ? <Badge>{tx.accountName}</Badge> : null}
          {tx.source === "apple_pay_shortcut" ? <Badge tone="blue">נקלט אוטומטית</Badge> : null}
          {tx.source === "csv_import" ? <Badge tone="blue">ייבוא קובץ</Badge> : null}
          {tx.status === "draft" ? <Badge tone="cream">ממתין לאישור</Badge> : null}
        </div>
      </div>

      {tx.status === "draft" ? (
        <div className="rounded-2xl bg-cream/70 p-4 text-sm leading-relaxed text-ink-2">
          הפעולה נקלטה אבל עוד לא נספרה ביתרות. כדאי לוודא את הסכום והקטגוריה ולאשר.
        </div>
      ) : null}

      {editable ? (
        <>
          <div>
            <p className="mb-2 flex items-center justify-between text-sm font-medium text-ink-2">
              קטגוריה
              {tx.method && tx.method !== "manual" && tx.confidence !== null ? (
                <span className="text-xs font-normal text-ink-3">
                  {tx.method === "ai" ? "סווג בעזרת AI" : tx.method === "learned" ? "לפי תיקון קודם שלך" : tx.method === "user_rule" ? "לפי כלל שהגדרת" : "זוהה אוטומטית"} · ביטחון {Math.round(tx.confidence * 100)}%
                </span>
              ) : null}
            </p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
              {cats.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={categoryId === c.id}
                  onClick={() => {
                    setCategoryId(c.id);
                    setSubId(null);
                  }}
                  className={cn("flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center text-[11.5px] leading-tight", categoryId === c.id ? "bg-white font-medium ring-2 ring-green" : "bg-white text-ink-3")}
                >
                  <CategoryBadge icon={c.icon} color={c.color} size="sm" />
                  <span className="line-clamp-2">{c.name}</span>
                </button>
              ))}
            </div>
            {categoryId !== tx.categoryId && tx.merchant ? <p className="mt-2 text-xs text-ink-3">נזכור את הבחירה הזו לפעולות הבאות מ{tx.merchant}.</p> : null}
          </div>
          {subs.length ? (
            <div className="flex flex-wrap gap-2">
              {subs.map((s) => (
                <button key={s.id} type="button" onClick={() => setSubId(subId === s.id ? null : s.id)} className={cn("h-9 rounded-xl px-3 text-sm", subId === s.id ? "bg-ink text-white" : "bg-mist text-ink-2")}>
                  {s.name}
                </button>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="בית עסק" htmlFor="tx-merchant">
              <Input id="tx-merchant" value={merchant} onChange={(e) => setMerchant(e.target.value)} maxLength={120} />
            </Field>
            <Field label="סכום" htmlFor="tx-amount">
              <AmountInput id="tx-amount" value={amount} onChange={setAmount} currency={tx.currency === "USD" ? "$" : "₪"} />
            </Field>
          </div>
        </>
      ) : null}
      <Field label="הערה" htmlFor="tx-notes">
        <Input id="tx-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-clay-ink">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        {tx.status === "draft" ? (
          <Button className="flex-1" size="lg" loading={pending} onClick={() => save("posted")} disabled={!categoryId && editable}>
            אישור הפעולה
          </Button>
        ) : (
          <Button className="flex-1" size="lg" loading={pending} onClick={() => save()}>
            שמירה
          </Button>
        )}
        {confirmDelete ? (
          <Button
            variant="danger"
            size="lg"
            loading={pending}
            onClick={() =>
              start(async () => {
                const res = await removeTransaction(tx.id);
                if (!res.ok) return setError(res.error);
                toast("הפעולה נמחקה");
                router.refresh();
                onClose();
              })
            }
          >
            למחוק?
          </Button>
        ) : (
          <Button variant="secondary" size="lg" onClick={() => setConfirmDelete(true)} aria-label="מחיקה">
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
