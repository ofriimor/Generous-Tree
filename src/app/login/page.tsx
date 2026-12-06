import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isDemo } from "@/lib/env";
import { getContext } from "@/lib/server/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "כניסה" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  if (await getContext()) redirect("/");
  const sp = await searchParams;
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-5 py-12">
      <div className="pointer-events-none absolute -top-40 start-1/2 size-[520px] -translate-x-1/2 rounded-full bg-cream/70 blur-3xl rtl:translate-x-1/2" aria-hidden />
      <div className="relative w-full max-w-sm">
        <div className="mb-10 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/logo.svg" alt="" className="mx-auto size-20 rounded-[26px] shadow-lift" />
          <h1 className="mt-6 text-[34px] font-bold tracking-tight">עץ נדיב</h1>
          <p className="mt-2 text-[17px] text-ink-3">הכסף שלך, בשליטה שלך.</p>
        </div>
        {sp.deleted ? <p className="mb-4 rounded-2xl bg-green-soft p-3 text-center text-sm text-green-ink">החשבון וכל הנתונים נמחקו.</p> : null}
        <LoginForm demo={isDemo()} />
        <p className="mt-10 text-center text-xs leading-relaxed text-ink-3">
          עץ נדיב הוא כלי למעקב ולתכנון. הוא לא מבצע פעולות בחשבונות שלך ואינו ייעוץ פיננסי או ייעוץ השקעות מורשה.
        </p>
      </div>
    </main>
  );
}
