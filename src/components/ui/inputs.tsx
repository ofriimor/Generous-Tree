"use client";

import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./primitives";

/** Amount input: numeric keyboard, shekel suffix, LTR digits inside RTL layout. */
export function AmountInput({
  value,
  onChange,
  id,
  placeholder = "0",
  currency = "₪",
  autoFocus,
  large,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  placeholder?: string;
  currency?: string;
  autoFocus?: boolean;
  large?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div className={cn("relative flex items-center rounded-2xl border border-line bg-white transition-colors focus-within:border-green focus-within:ring-4 focus-within:ring-green/10", large ? "h-16" : "h-12")}>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        dir="ltr"
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        className={cn("h-full w-full rounded-2xl bg-transparent ps-4 pe-10 text-end font-medium tabular-nums outline-none placeholder:text-ink-3/50", large ? "text-3xl font-semibold" : "text-[16px]")}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,-]/g, ""))}
      />
      <span className={cn("pointer-events-none absolute end-4 text-ink-3", large ? "text-xl" : "text-sm")}>{currency}</span>
    </div>
  );
}

export function Chip({ selected, onClick, children, className }: { selected: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 rounded-2xl border px-4 py-2 text-[15px] transition-all duration-200 active:scale-[0.97]",
        selected ? "border-green bg-green-soft font-medium text-green-deep" : "border-line bg-white text-ink-2 hover:border-ink-3/40",
        className,
      )}
    >
      {selected ? <Check className="size-4" strokeWidth={2.5} /> : null}
      {children}
    </button>
  );
}

export function Scale({ value, onChange, min = 1, max = 5, labels, name }: { value: number | null; onChange: (v: number) => void; min?: number; max?: number; labels: [string, string]; name: string }) {
  const items = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div>
      <div className="flex gap-2" role="radiogroup" aria-label={name}>
        {items.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            onClick={() => onChange(n)}
            className={cn("h-11 flex-1 rounded-xl border text-sm font-medium transition-all", value === n ? "border-green bg-green text-white" : "border-line bg-white text-ink-2 hover:border-ink-3/40")}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-ink-3">
        <span>{labels[0]}</span>
        <span>{labels[1]}</span>
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-8 w-[52px] shrink-0 rounded-full transition-colors duration-200", checked ? "bg-green" : "bg-line")}
    >
      <span className={cn("absolute top-1 size-6 rounded-full bg-white shadow transition-all duration-200 ease-[var(--ease-ios)]", checked ? "start-[24px]" : "start-1")} />
    </button>
  );
}
