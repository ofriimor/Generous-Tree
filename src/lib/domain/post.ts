import { buildPostings, type PostingLine } from "./ledger";
import { saleCostBasis } from "./portfolio";
import type { Account, LedgerEntry, Transaction } from "./types";

/** Build ledger lines for a transaction, resolving sale cost basis from prior history. */
export function postingsFor(tx: Transaction, accounts: Account[], allTransactions: Transaction[]): PostingLine[] {
  const ctx = { accounts: new Map(accounts.map((a) => [a.id, a])) } as Parameters<typeof buildPostings>[1];
  if (tx.kind === "investment_sell" && tx.investment && tx.status === "posted") {
    const broker = tx.counterAccountId ?? tx.accountId;
    if (broker) {
      const basis = saleCostBasis(allTransactions, broker, tx.investment.securityId, tx.investment.quantity, tx.occurredAt, tx.id);
      ctx.saleCostBasis = { native: basis.native, base: basis.base };
    }
  }
  return buildPostings(tx, ctx);
}

export function toEntries(tx: Transaction, lines: PostingLine[], newId: () => string): LedgerEntry[] {
  return lines.map((l) => ({ ...l, id: newId(), transactionId: tx.id, userId: tx.userId, occurredAt: tx.occurredAt }));
}

/** Rebuild the whole ledger from transactions (used by tests and integrity checks). */
export function rebuildLedger(accounts: Account[], transactions: Transaction[], newId: () => string): LedgerEntry[] {
  const sorted = [...transactions].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const out: LedgerEntry[] = [];
  for (const tx of sorted) out.push(...toEntries(tx, postingsFor(tx, accounts, sorted), newId));
  return out;
}
