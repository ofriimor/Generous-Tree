import type { Metadata } from "next";
import { aiConfigured } from "@/lib/env";
import { requireOnboarded } from "@/lib/server/session";
import { AssistantView } from "./assistant-view";

export const metadata: Metadata = { title: "העוזר שלי" };

export default async function AssistantPage() {
  const ctx = await requireOnboarded();
  const profile = await ctx.store.getProfile();
  return <AssistantView name={profile?.displayName ?? ""} aiMode={aiConfigured() && (profile?.aiEnabled ?? true)} gender={profile?.grammaticalGender ?? "neutral"} />;
}
