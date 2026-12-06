import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import type { IntegrationToken } from "@/lib/domain/types";
import { parseAmount } from "@/lib/money";
import { aiClassifier } from "../ai/classifier";
import type { AppContext } from "../session";
import type { SystemStore } from "../store/types";
import { recordTransaction, UserFacingError } from "./transactions";

/**
 * Secure ingestion of Apple Pay transactions sent by an iOS Shortcuts
 * "Transaction" (Wallet) personal automation. Accepts only fields that
 * automation exposes (merchant, amount, card, name) plus the date the
 * Shortcut adds. Missing data → reviewable draft, never invented values.
 */

const PEPPER = process.env.INGEST_TOKEN_PEPPER ?? "";

export function hashToken(raw: string): string {
  return PEPPER ? createHmac("sha256", PEPPER).update(raw).digest("hex") : createHash("sha256").update(raw).digest("hex");
}

export function generateToken(): { raw: string; hash: string; prefix: string } {
  const raw = `gt_live_${randomBytes(24).toString("base64url")}`;
  return { raw, hash: hashToken(raw), prefix: raw.slice(0, 12) };
}

export async function createIngestToken(ctx: AppContext, name: string, defaultAccountId: string | null) {
  const { raw, hash, prefix } = generateToken();
  const token: IntegrationToken = {
    id: crypto.randomUUID(),
    userId: ctx.userId,
    name: name.slice(0, 40) || "Apple Pay",
    tokenHash: hash,
    prefix,
    defaultAccountId,
    createdAt: new Date().toISOString(),
    revokedAt: null,
    lastUsedAt: null,
  };
  await ctx.store.saveToken(token);
  await ctx.store.appendAudit({ action: "integration.token_created", entity: "integration_token", entityId: token.id, meta: { prefix } });
  return { token, raw };
}

export async function revokeIngestToken(ctx: AppContext, id: string) {
  const t = (await ctx.store.listTokens()).find((x) => x.id === id);
  if (!t || t.revokedAt) return;
  await ctx.store.saveToken({ ...t, revokedAt: new Date().toISOString() });
  await ctx.store.appendAudit({ action: "integration.token_revoked", entity: "integration_token", entityId: id, meta: {} });
}

const CURRENCY_SYMBOLS: [RegExp, string][] = [
  [/₪|ILS|NIS|ש"ח|ש״ח/i, "ILS"],
  [/\$|USD/i, "USD"],
  [/€|EUR/i, "EUR"],
  [/£|GBP/i, "GBP"],
];

export function parseWalletAmount(raw: unknown, fallbackCurrency?: string | null): { amount: string | null; currency: string } {
  const s = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw : "";
  let currency = fallbackCurrency && /^[A-Z]{3}$/.test(fallbackCurrency) ? fallbackCurrency : "ILS";
  for (const [re, code] of CURRENCY_SYMBOLS) if (re.test(s)) currency = code;
  // Wallet may format amounts with a comma decimal separator in some locales.
  const normalized = /^\D*\d{1,3}(\.\d{3})*,\d{1,2}\D*$/.test(s.trim()) ? s.replace(/\./g, "").replace(",", ".") : s;
  const d = parseAmount(normalized);
  return { amount: d && d.gt(0) ? d.abs().toString() : null, currency };
}

export const ingestBodySchema = z
  .object({
    merchant: z.string().max(200).optional().nullable(),
    amount: z.union([z.string().max(40), z.number()]).optional().nullable(),
    currency: z.string().max(8).optional().nullable(),
    card: z.string().max(80).optional().nullable(),
    name: z.string().max(200).optional().nullable(),
    timestamp: z.string().max(60).optional().nullable(),
    transaction_id: z.string().max(120).optional().nullable(),
    test: z.boolean().optional(),
  })
  .strict();

export type IngestResult =
  | { status: 200 | 201; body: { ok: true; status: "created" | "draft" | "duplicate" | "test"; transaction_id: string | null; message: string } }
  | { status: 400 | 401 | 413 | 422 | 429 | 503; body: { ok: false; error: string } };

const fail = (status: 400 | 401 | 413 | 422 | 429 | 503, error: string): IngestResult => ({ status, body: { ok: false, error } });

function safeEqualHex(a: string, b: string) {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export async function ingest(system: SystemStore, authHeader: string | null, rawBody: string, opts: { demo: boolean }): Promise<IngestResult> {
  const raw = authHeader?.match(/^Bearer\s+(gt_live_[A-Za-z0-9_-]{20,80})$/)?.[1];
  if (!raw) return fail(401, "unauthorized");
  const hash = hashToken(raw);
  const token = await system.findTokenByHash(hash);
  if (!token || token.revokedAt || !safeEqualHex(token.tokenHash, hash)) return fail(401, "unauthorized");

  const since = new Date(Date.now() - 3600_000).toISOString();
  if ((await system.countRecentEvents(token.id, since)) >= env.ingestRateLimitPerHour) return fail(429, "rate limit exceeded");
  if (rawBody.length > 4096) return fail(413, "payload too large");

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return fail(400, "invalid JSON");
  }
  const parsed = ingestBodySchema.safeParse(json);
  const now = new Date().toISOString();
  const log = (status: "accepted" | "duplicate" | "rejected", idempotencyKey: string, transactionId: string | null, message: string | null) =>
    system.logIntegrationEvent({ id: crypto.randomUUID(), userId: token.userId, tokenId: token.id, idempotencyKey, status, transactionId, message, receivedAt: now });

  if (!parsed.success) {
    await log("rejected", `invalid:${now}`, null, "invalid payload");
    return fail(422, "invalid payload");
  }
  const b = parsed.data;
  await system.touchToken(token.id);

  if (b.test) {
    await log("accepted", `test:${now}`, null, "connection test");
    return { status: 200, body: { ok: true, status: "test", transaction_id: null, message: "החיבור עובד" } };
  }

  const ts = b.timestamp && !Number.isNaN(Date.parse(b.timestamp)) ? new Date(b.timestamp) : new Date();
  // Reject timestamps far in the future (clock skew allowance: 1 day).
  const occurredAt = ts.getTime() > Date.now() + 86_400_000 ? new Date() : ts;
  const { amount, currency } = parseWalletAmount(b.amount, b.currency);
  const merchant = (b.merchant ?? b.name ?? "").replace(/[\u0000-\u001f]/g, "").trim() || null;
  const minute = occurredAt.toISOString().slice(0, 16);
  const idempotencyKey = b.transaction_id
    ? `id:${b.transaction_id}`
    : `h:${createHash("sha256").update(`${token.id}|${merchant}|${amount}|${currency}|${minute}`).digest("hex").slice(0, 40)}`;

  const existing = await system.findAcceptedEvent(token.userId, idempotencyKey);
  if (existing) {
    await log("duplicate", idempotencyKey, existing.transactionId, "duplicate");
    return { status: 200, body: { ok: true, status: "duplicate", transaction_id: existing.transactionId, message: "הפעולה כבר נרשמה" } };
  }

  const store = system.storeForUser(token.userId);
  const ctx: AppContext = { userId: token.userId, email: null, demo: opts.demo, store, system };
  const accounts = await store.listAccounts();
  const byCard = b.card ? accounts.find((a) => !a.isArchived && b.card && a.name.toLowerCase().includes(b.card.toLowerCase().slice(0, 12))) : undefined;
  const account =
    byCard ??
    accounts.find((a) => a.id === token.defaultAccountId && !a.isArchived) ??
    accounts.find((a) => a.type === "credit_card" && !a.isArchived) ??
    accounts.find((a) => a.type === "checking" && !a.isArchived);
  if (!account) {
    await log("rejected", idempotencyKey, null, "no account");
    return fail(422, "no account configured");
  }

  const incomplete = !amount || !merchant;
  try {
    const tx = await recordTransaction(
      ctx,
      {
        kind: "expense",
        amount: amount ?? "0",
        currency,
        occurredAt: occurredAt.toISOString(),
        merchant,
        notes: [b.card ? `כרטיס: ${b.card}` : null, b.name && b.name !== merchant ? b.name : null, incomplete ? "נתונים חסרים — לבדיקה" : null].filter(Boolean).join(" · ") || null,
        paymentMethod: "apple_pay",
        accountId: account.id,
        status: incomplete ? "draft" : "posted",
      },
      { source: "apple_pay_shortcut", externalId: idempotencyKey, ai: aiClassifier() },
    );
    await log("accepted", idempotencyKey, tx.id, tx.status === "draft" ? "draft" : null);
    return {
      status: 201,
      body: { ok: true, status: tx.status === "draft" ? "draft" : "created", transaction_id: tx.id, message: tx.status === "draft" ? "נשמר לבדיקה" : "נרשם" },
    };
  } catch (e) {
    const msg = e instanceof UserFacingError ? e.message : "processing error";
    if (/duplicate/i.test(String(e))) {
      return { status: 200, body: { ok: true, status: "duplicate", transaction_id: null, message: "הפעולה כבר נרשמה" } };
    }
    await log("rejected", idempotencyKey, null, msg.slice(0, 120));
    return fail(422, "could not record transaction");
  }
}
