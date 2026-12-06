"use client";

import clsx from "clsx";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

export function cn(...args: Parameters<typeof clsx>) {
  return clsx(...args);
}

type Variant = "primary" | "secondary" | "ghost" | "danger" | "cream";

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg"; loading?: boolean }>(
  function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }, ref) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-medium transition-[transform,background-color,opacity] duration-200 ease-[var(--ease-ios)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" && "h-9 rounded-xl px-3.5 text-sm",
          size === "md" && "h-11 rounded-2xl px-5 text-[15px]",
          size === "lg" && "h-14 rounded-[18px] px-6 text-base",
          variant === "primary" && "bg-green text-white hover:bg-green-ink",
          variant === "secondary" && "bg-mist text-ink hover:bg-[#dfded6]",
          variant === "ghost" && "text-ink-2 hover:bg-mist",
          variant === "danger" && "bg-clay-soft text-clay-ink hover:bg-[#f0d8d2]",
          variant === "cream" && "bg-cream text-ink hover:bg-[#efe3b0]",
          className,
        )}
        {...rest}
      >
        {loading ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden /> : null}
        {children}
      </button>
    );
  },
);

export function Card({ className, children, as: As = "section", ...rest }: { className?: string; children: ReactNode; as?: "section" | "div" | "article" } & Record<string, unknown>) {
  return (
    <As className={cn("card p-5 sm:p-6", className)} {...rest}>
      {children}
    </As>
  );
}

export function SectionTitle({ title, action, subtitle }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-sm text-ink-3">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={cn(
        "h-12 w-full rounded-2xl border border-line bg-white px-4 text-[15px] text-ink placeholder:text-ink-3/70 transition-colors focus:border-green focus:outline-none focus:ring-4 focus:ring-green/10",
        className,
      )}
      {...rest}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select
      ref={ref}
      className={cn("h-12 w-full appearance-none rounded-2xl border border-line bg-white px-4 text-[15px] text-ink focus:border-green focus:outline-none focus:ring-4 focus:ring-green/10", className)}
      {...rest}
    >
      {children}
    </select>
  );
});

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-ink-2">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-sm text-clay-ink" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
  size = "md",
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  size?: "sm" | "md";
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn("scrollbar-none inline-flex min-w-0 max-w-full overflow-x-auto rounded-2xl bg-mist/80 p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "shrink-0 whitespace-nowrap rounded-xl font-medium transition-all duration-200",
            size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-4 text-sm",
            o.value === value ? "bg-white text-ink shadow-[0_1px_3px_rgb(0_0_0/0.08)]" : "text-ink-3 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Progress({ value, color = "var(--color-green)", track = "var(--color-mist)", className, label }: { value: number; color?: string; track?: string; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full", className)} style={{ background: track }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label}>
      <div className="h-full rounded-full transition-[width] duration-700 ease-[var(--ease-ios)]" style={{ width: `${v * 100}%`, background: color }} />
    </div>
  );
}

export function Badge({ tone = "neutral", children, className }: { tone?: "neutral" | "green" | "clay" | "blue" | "cream"; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
        tone === "neutral" && "bg-mist text-ink-2",
        tone === "green" && "bg-green-soft text-green-ink",
        tone === "clay" && "bg-clay-soft text-clay-ink",
        tone === "blue" && "bg-blue-soft text-blue-ink",
        tone === "cream" && "bg-cream text-ink",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-4 flex size-16 items-center justify-center rounded-[22px] bg-cream text-green">{icon}</div>
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mt-1 max-w-xs text-sm leading-relaxed text-ink-3">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function Tip({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" className="inline-flex size-5 items-center justify-center rounded-full text-[11px] font-semibold text-ink-3 ring-1 ring-line hover:text-ink" aria-label={text}>
        ?
      </button>
      <span role="tooltip" className="pointer-events-none absolute bottom-full start-1/2 z-30 mb-2 w-56 -translate-x-1/2 rounded-xl bg-ink px-3 py-2 text-xs leading-relaxed text-white opacity-0 shadow-lift transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 rtl:translate-x-1/2">
        {text}
      </span>
    </span>
  );
}
