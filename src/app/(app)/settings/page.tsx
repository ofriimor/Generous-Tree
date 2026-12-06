import type { Metadata } from "next";
import { ACCOUNT_TYPE_LABELS } from "@/lib/domain/defaults";
import { isLiability } from "@/lib/domain/ledger";
import { INSIGHT_TYPES } from "@/lib/domain/insights";
import { aiConfigured } from "@/lib/env";
import { toMoneyString, ZERO } from "@/lib/money";
import { requireOnboarded } from "@/lib/server/session";
import { loadFinance } from "@/lib/server/services/overview";
import { categoryViews } from "@/lib/server/views";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = { title: "הגדרות" };

export default async function SettingsPage() {
  const ctx = await requireOnboarded();
  const fin = await loadFinance(ctx);
  const tokens = await ctx.store.listTokens();
  return (
    <SettingsView
      demo={ctx.demo}
      email={ctx.email}
      profile={{ displayName: fin.profile.displayName, grammaticalGender: fin.profile.grammaticalGender, aiEnabled: fin.profile.aiEnabled, privacyMode: fin.profile.privacyMode, insightPreferences: fin.profile.insightPreferences }}
      aiConfigured={aiConfigured()}
      insightTypes={INSIGHT_TYPES}
      accounts={fin.accounts.map((a) => {
        const b = fin.balances.get(a.id);
        const cash = b?.cash ?? ZERO;
        return { id: a.id, name: a.name, type: a.type, typeLabel: ACCOUNT_TYPE_LABELS[a.type], currency: a.currency, archived: a.isArchived, balance: toMoneyString(isLiability(a.type) ? cash.neg() : cash), liability: isLiability(a.type) };
      })}
      categories={categoryViews(fin.categories)}
      applePayActive={tokens.some((t) => !t.revokedAt)}
    />
  );
}
