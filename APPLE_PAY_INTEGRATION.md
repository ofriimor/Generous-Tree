# Apple Pay integration

## Feasibility findings (researched December 2026)

- A web app **cannot** observe Apple Pay / NFC payments or read Wallet data. The only supported, user-controlled path is an **iOS Shortcuts personal automation** with the **Transaction** trigger (introduced in iOS 17; shown as **“Wallet”** in iOS 26+).
- When the automation fires, the **Shortcut Input** exposes only these fields: **Transaction, Card (or Pass), Merchant, Amount, Name**. There is no currency field (the amount string may include a currency symbol), no transaction ID and no card number.
- The automation can be set to **Run Immediately** (no confirmation prompt).
- A **Get Contents of URL** action can send an HTTPS POST with headers and a JSON body.
- It fires for in-person Apple Pay taps with cards in Wallet. It depends on the issuer delivering transaction notifications to Wallet; Apple developer-forum reports describe the trigger occasionally timing out or arriving late. Online purchases generally don't trigger it. Behaviour with specific Israeli issuers varies — the app treats every event as best-effort and supports manual entry / CSV import as fallbacks.
- A pre-built downloadable Shortcut is not provided: shared shortcuts must be exported and signed from an Apple device, and embedding a per-user secret in a shared file would be unsafe. The setup page gives exact, Hebrew step-by-step instructions instead.

## Flow

```
Apple Pay tap → Wallet automation (Run Immediately) → Get Contents of URL (POST, Bearer token)
  → /api/transactions/ingest → token check → rate limit → schema validation → idempotency
  → account mapping → categorization (rules → learned → history → keywords → AI) → ledger posting
  → dashboards / budgets / insights update on next view → user can review or correct
```

## Endpoint

`POST /api/transactions/ingest`

Headers: `Authorization: Bearer gt_live_…`, `Content-Type: application/json`

Body (all optional except as noted; unknown fields are rejected):

```json
{
  "merchant": "Shufersal Deal",          // Shortcut Input → Merchant
  "amount": "₪123.40",                   // Shortcut Input → Amount (symbol → currency)
  "card": "Visa",                        // Shortcut Input → Card or Pass
  "name": "Shufersal Deal",              // Shortcut Input → Name
  "timestamp": "2026-12-06T18:42:00+02:00", // Current Date, ISO 8601
  "transaction_id": "optional-if-ever-available",
  "test": false
}
```

Responses: `201 {status: "created" | "draft"}`, `200 {status: "duplicate" | "test"}`, `401`, `413`, `422`, `429`, `503`. Responses never include financial data.

Rules:
- Missing amount or merchant → **draft** (no ledger effect) flagged for review. Low-confidence AI categorization from the automation → draft.
- Idempotency key: `transaction_id` if sent, else SHA-256 of token + merchant + amount + currency + minute. Duplicates return the original result.
- Account: card name matched against account names → token's default account → first credit card → checking.

## Security

- Tokens: 192-bit random, shown once, stored as SHA-256 (optionally HMAC with `INGEST_TOKEN_PEPPER`), constant-time compare, revocable, `last_used_at` tracked.
- Per-token rate limit (default 60/hour) backed by `integration_events`.
- 4 KB body cap, strict schema, control characters stripped; merchant text is treated as untrusted data in AI prompts.
- Writes use the service role **only after** token validation and are scoped to the token owner. Every request is logged in `integration_events`; token lifecycle in `audit_logs`.
- The endpoint is excluded from session middleware and has no CORS; it cannot read data.

## User setup (also in-app at `/settings/apple-pay`)

1. Settings → חיבור Apple Pay → create a token (choose default account).
2. Shortcuts → Automation → + → **Wallet** (iOS 26+) / **Transaction** (iOS 17–18) → select cards → **Run Immediately** → New Blank Automation.
3. Add **Get Contents of URL** → paste the endpoint → Method POST → Header `Authorization: Bearer <token>` → Request Body JSON with `merchant`, `amount`, `card`, `name` mapped from Shortcut Input, and `timestamp` from Current Date (ISO 8601).
4. Pay with Apple Pay; the status card shows the last received event.

## Testing

`tests/unit/ingest.test.ts` covers token auth, revocation, duplicates, drafts on missing data, strict schema, cross-user isolation and rate limiting. `tests/e2e/app.spec.ts` checks unauthenticated rejection.

## Future: Bit and banks

Bit has manual quick entry. The transaction model already supports `source`, `external_id` and per-source idempotency, so an authorized Bit or open-banking connector can be added as another ingestion source without changing the ledger.
