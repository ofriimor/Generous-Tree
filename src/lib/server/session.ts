import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { isDemo, env } from "@/lib/env";
import { MemorySystemStore, MemoryUserStore } from "./store/memory";
import { SupabaseSystemStore, SupabaseUserStore } from "./store/supabase";
import type { SystemStore, UserStore } from "./store/types";
import { supabaseServer, supabaseService } from "./supabase";

export const DEMO_COOKIE = "gt_demo";

export interface AppContext {
  userId: string;
  email: string | null;
  demo: boolean;
  store: UserStore;
  /** Reads reference data; writes cache data only when a service key exists. */
  system: SystemStore;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const getContext = cache(async (): Promise<AppContext | null> => {
  if (isDemo()) {
    const jar = await cookies();
    const uid = jar.get(DEMO_COOKIE)?.value;
    if (!uid || !UUID.test(uid)) return null;
    return { userId: uid, email: null, demo: true, store: new MemoryUserStore(uid), system: new MemorySystemStore() };
  }
  const db = await supabaseServer();
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return null;
  const system = env.supabaseServiceKey ? new SupabaseSystemStore(supabaseService()) : new SupabaseSystemStore(db);
  return { userId: data.user.id, email: data.user.email ?? null, demo: false, store: new SupabaseUserStore(db, data.user.id), system };
});

export async function requireContext(): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  return ctx;
}

/** Pages inside the app also require completed onboarding. */
export async function requireOnboarded(): Promise<AppContext> {
  const ctx = await requireContext();
  const profile = await ctx.store.getProfile();
  if (!profile?.onboardingCompletedAt) redirect("/onboarding");
  return ctx;
}
