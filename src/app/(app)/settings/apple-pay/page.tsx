import type { Metadata } from "next";
import { headers } from "next/headers";
import { env } from "@/lib/env";
import { requireOnboarded } from "@/lib/server/session";
import { ApplePayView } from "./apple-pay-view";

export const metadata: Metadata = { title: "חיבור Apple Pay" };

export default async function ApplePayPage() {
  const ctx = await requireOnboarded();
  const [tokens, events, accounts, txs] = await Promise.all([ctx.store.listTokens(), ctx.store.listIntegrationEvents(20), ctx.store.listAccounts(), ctx.store.listTransactions()]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = env.appUrl || `${proto}://${host}`;
  const last = txs.find((t) => t.source === "apple_pay_shortcut");
  return (
    <ApplePayView
      endpoint={`${origin}/api/transactions/ingest`}
      demo={ctx.demo}
      tokens={tokens.map((t) => ({ id: t.id, name: t.name, prefix: t.prefix, createdAt: t.createdAt, revokedAt: t.revokedAt, lastUsedAt: t.lastUsedAt, defaultAccount: accounts.find((a) => a.id === t.defaultAccountId)?.name ?? null }))}
      events={events.map((e) => ({ id: e.id, status: e.status, message: e.message, receivedAt: e.receivedAt, hasTx: Boolean(e.transactionId) }))}
      lastTransaction={last ? { merchant: last.merchant, amount: last.amount, at: last.occurredAt, status: last.status } : null}
      accounts={accounts.filter((a) => !a.isArchived && ["credit_card", "checking"].includes(a.type)).sort((a, b) => (a.type === "credit_card" ? -1 : 0) - (b.type === "credit_card" ? -1 : 0)).map((a) => ({ id: a.id, name: a.name }))}
    />
  );
}
