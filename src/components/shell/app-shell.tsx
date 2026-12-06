"use client";

import { Home, LineChart, MessageCircle, Plus, Settings, Target, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { setPrivacyMode } from "@/app/actions";
import { PrivacyProvider, ToastProvider } from "@/components/ui/feedback";
import { cn } from "@/components/ui/primitives";
import { QuickAdd, type QuickAddTab } from "./quick-add";

export interface ShellAccount {
  id: string;
  name: string;
  type: string;
  currency: string;
}
export interface ShellCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: "expense" | "income";
  parentId: string | null;
}

const NAV = [
  { href: "/", label: "הבית", icon: Home },
  { href: "/money", label: "ניהול כסף", icon: Wallet },
  { href: "/investments", label: "השקעות", icon: LineChart },
  { href: "/goals", label: "היעדים שלי", icon: Target },
  { href: "/assistant", label: "העוזר שלי", icon: MessageCircle },
];

const ShellCtx = createContext<{ openQuickAdd: (tab?: QuickAddTab) => void; accounts: ShellAccount[]; categories: ShellCategory[] }>({
  openQuickAdd: () => {},
  accounts: [],
  categories: [],
});
export const useShell = () => useContext(ShellCtx);

export function AppShell({ children, demo, name, privacy, accounts, categories }: { children: ReactNode; demo: boolean; name: string; privacy: boolean; accounts: ShellAccount[]; categories: ShellCategory[] }) {
  const path = usePathname();
  const [qa, setQa] = useState<{ open: boolean; tab: QuickAddTab }>({ open: false, tab: "expense" });
  const openQuickAdd = useCallback((tab: QuickAddTab = "expense") => setQa({ open: true, tab }), []);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const onPrivacy = useCallback((v: boolean) => void setPrivacyMode(v), []);

  return (
    <ToastProvider>
      <PrivacyProvider initial={privacy} onChange={onPrivacy}>
        <ShellCtx.Provider value={{ openQuickAdd, accounts, categories }}>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[70] focus:rounded-xl focus:bg-ink focus:px-4 focus:py-2 focus:text-white">
            דילוג לתוכן
          </a>
          <div className="min-h-dvh lg:flex">
            {/* Desktop sidebar (right side in RTL) */}
            <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-e border-line/70 bg-paper px-4 py-6 lg:flex">
              <Link href="/" className="mb-8 flex items-center gap-3 px-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/logo.svg" alt="" className="size-10 rounded-[14px]" />
                <span className="text-xl font-bold tracking-tight">עץ נדיב</span>
              </Link>
              <button
                type="button"
                onClick={() => openQuickAdd()}
                className="mb-6 flex h-12 items-center justify-center gap-2 rounded-2xl bg-green font-medium text-white transition hover:bg-green-ink active:scale-[0.98]"
              >
                <Plus className="size-5" /> הוספת פעולה
              </button>
              <nav aria-label="ניווט ראשי" className="space-y-1">
                {NAV.map((n) => (
                  <Link
                    key={n.href}
                    href={n.href}
                    aria-current={active(n.href) ? "page" : undefined}
                    className={cn("flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] transition-colors", active(n.href) ? "bg-white font-semibold text-ink shadow-soft" : "text-ink-2 hover:bg-mist/70")}
                  >
                    <n.icon className={cn("size-5", active(n.href) ? "text-green" : "text-ink-3")} strokeWidth={active(n.href) ? 2.2 : 1.8} />
                    {n.label}
                  </Link>
                ))}
              </nav>
              <div className="flex-1" />
              {demo ? <p className="mb-3 rounded-xl bg-cream px-3 py-2 text-xs leading-relaxed text-ink-2">מצב הדגמה · נתונים סינתטיים</p> : null}
              <Link
                href="/settings"
                aria-current={active("/settings") ? "page" : undefined}
                className={cn("flex h-11 items-center gap-3 rounded-xl px-3 text-[15px]", active("/settings") ? "bg-white font-semibold shadow-soft" : "text-ink-2 hover:bg-mist/70")}
              >
                <span className="flex size-7 items-center justify-center rounded-full bg-blue-soft text-xs font-semibold text-blue-ink">{name.slice(0, 1) || "?"}</span>
                הגדרות ופרופיל
              </Link>
            </aside>

            <div className="min-w-0 flex-1">
              {/* Mobile top bar */}
              <header className="sticky top-0 z-30 flex items-center justify-between bg-paper/85 px-5 pb-2 pt-[max(env(safe-area-inset-top),12px)] backdrop-blur-xl lg:hidden">
                <Link href="/" className="flex items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/logo.svg" alt="" className="size-8 rounded-[11px]" />
                  <span className="font-bold">עץ נדיב</span>
                </Link>
                <div className="flex items-center gap-2">
                  {demo ? <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-ink-2">הדגמה</span> : null}
                  <Link href="/settings" aria-label="הגדרות" className="flex size-9 items-center justify-center rounded-full bg-white text-ink-2 shadow-soft">
                    <Settings className="size-[18px]" />
                  </Link>
                </div>
              </header>

              <main id="main" className="mx-auto w-full max-w-[1120px] px-4 pb-32 pt-2 sm:px-6 lg:px-10 lg:pb-16 lg:pt-10">
                {children}
              </main>
            </div>
          </div>

          {/* Mobile quick-add */}
          <button
            type="button"
            onClick={() => openQuickAdd()}
            aria-label="הוספת פעולה"
            className="fixed bottom-[calc(env(safe-area-inset-bottom)+84px)] end-5 z-40 flex size-14 items-center justify-center rounded-[20px] bg-green text-white shadow-lift transition active:scale-95 lg:hidden"
          >
            <Plus className="size-6" strokeWidth={2.4} />
          </button>

          {/* Mobile bottom navigation */}
          <nav aria-label="ניווט ראשי" className="fixed inset-x-0 bottom-0 z-40 border-t border-line/60 bg-paper/90 backdrop-blur-xl lg:hidden">
            <div className="safe-bottom mx-auto grid max-w-md grid-cols-5">
              {NAV.map((n) => {
                const on = active(n.href);
                return (
                  <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className="flex h-[62px] flex-col items-center justify-center gap-1">
                    <n.icon className={cn("size-[22px] transition-colors", on ? "text-green" : "text-ink-3")} strokeWidth={on ? 2.3 : 1.8} />
                    <span className={cn("text-[10.5px] leading-none", on ? "font-semibold text-ink" : "text-ink-3")}>{n.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>

          <QuickAdd open={qa.open} initialTab={qa.tab} onClose={() => setQa((s) => ({ ...s, open: false }))} accounts={accounts} categories={categories} />
        </ShellCtx.Provider>
      </PrivacyProvider>
    </ToastProvider>
  );
}
