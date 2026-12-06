import type { Account, AccountType, Transaction } from "@/lib/domain/types";

let n = 0;
export const id = () => `id_${++n}`;
export const USER = "user_a";

export function account(type: AccountType, over: Partial<Account> = {}): Account {
  return { id: id(), userId: USER, name: type, type, currency: "ILS", isArchived: false, createdAt: "2026-01-01T00:00:00Z", ...over };
}

export function tx(over: Partial<Transaction> & Pick<Transaction, "kind" | "amount">): Transaction {
  return {
    id: id(),
    userId: USER,
    status: "posted",
    occurredAt: "2026-11-10T10:00:00Z",
    currency: "ILS",
    fxRate: "1",
    merchant: null,
    notes: null,
    categoryId: null,
    subcategoryId: null,
    paymentMethod: null,
    accountId: null,
    counterAccountId: null,
    counterAmount: null,
    counterCurrency: null,
    source: "manual",
    externalId: null,
    categorizationConfidence: null,
    categorizationMethod: null,
    investment: null,
    createdAt: "2026-11-10T10:00:00Z",
    updatedAt: "2026-11-10T10:00:00Z",
    ...over,
  };
}
