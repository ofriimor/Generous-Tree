import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { requireOnboarded } from "@/lib/server/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireOnboarded();
  const [profile, accounts, categories] = await Promise.all([ctx.store.getProfile(), ctx.store.listAccounts(), ctx.store.listCategories()]);
  return (
    <AppShell
      demo={ctx.demo}
      name={profile?.displayName ?? ""}
      privacy={profile?.privacyMode ?? false}
      accounts={accounts.filter((a) => !a.isArchived).map((a) => ({ id: a.id, name: a.name, type: a.type, currency: a.currency }))}
      categories={categories.filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.name, icon: c.icon, color: c.color, kind: c.kind, parentId: c.parentId }))}
    >
      {children}
    </AppShell>
  );
}
