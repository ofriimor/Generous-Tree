import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireContext } from "@/lib/server/session";
import { OnboardingWizard } from "./wizard";

export const metadata: Metadata = { title: "בואו נכיר" };

export default async function OnboardingPage() {
  const ctx = await requireContext();
  const profile = await ctx.store.getProfile();
  if (profile?.onboardingCompletedAt) redirect("/");
  return <OnboardingWizard />;
}
