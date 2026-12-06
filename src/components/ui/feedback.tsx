"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CircleCheck, TriangleAlert, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { formatMoney, formatPercent } from "@/lib/money";
import { cn } from "./primitives";

/* ----------------------------- Privacy mode ----------------------------- */

const PrivacyCtx = createContext<{ hidden: boolean; toggle: () => void }>({ hidden: false, toggle: () => {} });
export const usePrivacy = () => useContext(PrivacyCtx);

export function PrivacyProvider({ initial, onChange, children }: { initial: boolean; onChange?: (v: boolean) => void; children: ReactNode }) {
  const [hidden, setHidden] = useState(initial);
  const toggle = useCallback(() => {
    setHidden((h) => {
      onChange?.(!h);
      return !h;
    });
  }, [onChange]);
  return <PrivacyCtx.Provider value={{ hidden, toggle }}>{children}</PrivacyCtx.Provider>;
}

export function Money({
  value,
  currency = "ILS",
  decimals,
  signed,
  className,
  tone,
}: {
  value: string | number;
  currency?: string;
  decimals?: number;
  signed?: boolean;
  className?: string;
  tone?: "auto" | "none";
}) {
  const { hidden } = usePrivacy();
  const n = Number(value);
  const color = tone === "auto" ? (n > 0 ? "text-green-ink" : n < 0 ? "text-clay-ink" : "") : "";
  return (
    <span className={cn("num", hidden && "privacy-blur", color, className)} aria-label={hidden ? "סכום מוסתר" : undefined}>
      {formatMoney(value, currency, { decimals, signed })}
    </span>
  );
}

export function Pct({ value, signed, className, tone }: { value: string | number | null; signed?: boolean; className?: string; tone?: "auto" }) {
  if (value === null || value === undefined) return <span className={className}>—</span>;
  const n = Number(value);
  const color = tone === "auto" ? (n > 0 ? "text-green-ink" : n < 0 ? "text-clay-ink" : "") : "";
  return <span className={cn("num", color, className)}>{formatPercent(value, { signed })}</span>;
}

/** Gain/loss with an arrow + sign so meaning never relies on color alone. */
export function Delta({ value, pct, currency = "ILS", className }: { value?: string | null; pct?: string | null; currency?: string; className?: string }) {
  const n = Number(value ?? pct ?? 0);
  const arrow = n > 0 ? "▲" : n < 0 ? "▼" : "•";
  const label = n > 0 ? "עלייה" : n < 0 ? "ירידה" : "ללא שינוי";
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-medium", n > 0 ? "text-green-ink" : n < 0 ? "text-clay-ink" : "text-ink-3", className)}>
      <span aria-label={label} className="text-[10px]">
        {arrow}
      </span>
      {value !== undefined && value !== null ? <Money value={value} currency={currency} signed /> : null}
      {pct !== undefined && pct !== null ? <span className="num">({formatPercent(pct, { signed: true })})</span> : null}
    </span>
  );
}

/* -------------------------------- Sheet --------------------------------- */

export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0]!;
        const last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    setTimeout(() => ref.current?.querySelector<HTMLElement>("[data-autofocus], input, select, button")?.focus(), 60);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <motion.div className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cn("safe-bottom relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] bg-paper shadow-lift sm:rounded-[28px]", wide ? "sm:max-w-2xl" : "sm:max-w-lg")}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", damping: 32, stiffness: 380 }}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between bg-paper/95 px-5 pb-3 pt-4 backdrop-blur sm:px-6">
              <div className="absolute start-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-line sm:hidden rtl:translate-x-1/2" aria-hidden />
              <h2 className="pt-1 text-lg font-semibold">{title}</h2>
              <button type="button" onClick={onClose} className="mt-1 inline-flex size-9 items-center justify-center rounded-full bg-mist text-ink-2 hover:bg-line" aria-label="סגירה">
                <X className="size-4" />
              </button>
            </div>
            <div className="px-5 pb-6 sm:px-6">{children}</div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

/* -------------------------------- Toasts -------------------------------- */

type Toast = { id: number; text: string; tone: "success" | "error" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ y: -16, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: -16, opacity: 0 }}
              className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-lift"
            >
              {t.tone === "success" ? <CircleCheck className="size-4 text-[#9fd39b]" /> : <TriangleAlert className="size-4 text-[#f0b4a8]" />}
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
