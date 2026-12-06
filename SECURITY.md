# Security & privacy

## Controls

| Area | Implementation |
|---|---|
| Authentication | Supabase Auth (email + password, email confirmation); sessions in httpOnly cookies refreshed by middleware |
| Authorization | Every server action / route resolves the user from the session and uses a user-scoped store; nothing accepts a user id from the client |
| Row-level security | Enabled **and forced** on every table. Owner policies (`user_id = auth.uid()`) plus ownership checks on referenced accounts, categories and goals (`owns_*` helpers) |
| Ledger integrity | Deferred constraint trigger rejects unbalanced transactions; atomic `save_transaction` RPC (SECURITY INVOKER) |
| Input validation | Zod on all actions and API bodies; decimal parsing; length limits; enum checks in SQL |
| XSS | React escaping; no `dangerouslySetInnerHTML`; CSV exports neutralize formula injection |
| CSRF | Server Actions use Next.js origin checks; API routes that mutate are token-authenticated (ingest) or same-origin JSON with session cookie (`SameSite=Lax`) |
| Headers | HSTS, `X-Frame-Options: DENY`, `nosniff`, strict referrer, restrictive permissions policy |
| Rate limiting | Ingestion: per token, DB-backed. Assistant: per user per hour + monthly token budget |
| Integration tokens | Random 192-bit, hashed at rest, shown once, revocable, constant-time compare |
| Secrets | Server-only env vars; service role used only for token-validated ingestion, reference-data caching and account deletion |
| Logging | No financial values or tokens in logs; audit trail in `audit_logs` (append-only for users) |
| AI | Minimal context (no name/email/account numbers to the classifier); untrusted text fenced as data; typed read-only tools; changes only via user-confirmed proposals; schema-validated outputs; model output never trusted for category ids outside the user's set |
| PWA | Service worker caches only static assets — never pages or API responses with financial data |
| Data rights | CSV/JSON export; full account deletion (data + auth user) |

## Never stored

Bank credentials, card numbers, Apple Pay card data. The app does not scrape banks.

## Reporting

Please report vulnerabilities privately to the repository owner rather than opening a public issue.
