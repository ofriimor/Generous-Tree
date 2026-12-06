# Architecture

## Overview

```
Browser (RTL PWA, React client components)
   │  server actions / fetch
Next.js App Router (Vercel)
   ├─ src/app/(app)/*            pages: server components build view models
   ├─ src/app/actions.ts         all mutations (validated with Zod, user-scoped)
   ├─ src/app/api/*              ingest · assistant · export · market · portfolio history
   ├─ src/lib/domain/*           pure, deterministic financial logic (tested)
   ├─ src/lib/server/services/*  orchestration: transactions, onboarding, ingest, overview
   ├─ src/lib/server/ai/*        provider-independent LLM layer, tools, assistant, classifier
   ├─ src/lib/server/store/*     persistence boundary: Supabase (RLS) | Memory (tests/demo)
   └─ src/lib/server/{fx,market} Bank of Israel FX · Twelve Data market data
Supabase Postgres (RLS on every table) + Supabase Auth
```

### Principles

- **One source of financial truth.** Every posted transaction expands into balanced ledger entries (`src/lib/domain/ledger.ts`). Balances, net worth, cash flow and budgets are *derived*; nothing writes a balance directly. Positions are derived from investment transactions (`portfolio.ts`).
- **Deterministic money, generative language.** All arithmetic uses `decimal.js`; values cross boundaries as decimal strings. The LLM never calculates — it calls typed tools and explains results.
- **Server-side authorization everywhere.** Each request resolves an `AppContext` (user id + user-scoped store). The Supabase store additionally runs under RLS with the user's JWT, so a bug in app code cannot read another user's rows.
- **Graceful degradation.** No AI key → calculated assistant + rules-based categorization. No market key → holdings valued at cost (flagged). No Supabase → demo mode.

## Key modules

| Module | Responsibility |
|---|---|
| `domain/ledger.ts` | Posting rules per transaction kind, balance check, account balances, reconciliation delta |
| `domain/portfolio.ts` | Average-cost positions, realized P&L, splits, valuation, allocation, value-vs-invested series |
| `domain/reports.ts` | Cash flow, category breakdown, series, merchants, recurring/subscription detection, unusual & duplicate detection, budgets, net worth |
| `domain/goals.ts` | Required contribution (annuity math), time to target, feasibility, priority allocation & conflicts, simulator + scenarios |
| `domain/plan.ts` | Onboarding plan with an explanation for every number |
| `domain/insights.ts` | Deterministic insights engine with stable de-dup keys and per-type opt-out |
| `domain/categorize.ts` | Hybrid categorization pipeline + AI output schema |
| `server/services/transactions.ts` | Validate → resolve FX/security → categorize → post → save atomically → re-post dependent sales → audit |
| `server/services/ingest.ts` | Apple Pay ingestion (token auth, rate limit, idempotency, drafts) |
| `server/ai/*` | `provider.ts` (Anthropic/OpenAI via fetch, budgets, timeouts), `tools.ts` (typed tools), `assistant.ts` (tool loop + calculated fallback), `classifier.ts` |

## Database

Migrations: `supabase/migrations/20261206000001_schema.sql`, `…0002_security.sql`.

| Table / view | Notes |
|---|---|
| `auth.users` | Supabase Auth (the "users" table) |
| `user_profiles`, `financial_preferences` | Onboarding profile; privacy/AI/insight preferences |
| `accounts` | checking, savings, cash, credit_card, brokerage, pension, education_fund, loan, other_asset/liability |
| `transactions` | Header: kind, status (posted/draft), amount + currency + historical `fx_rate`, category, payment method, source, external id |
| `ledger_entries` | Double-entry lines (account **or** nominal side, `cash`/`holdings` bucket, `amount` + `amount_base`). Deferred constraint trigger: lines of a transaction must sum to 0 |
| `investment_transactions` | Security, quantity, price, fee, split ratio (1:1 with a transaction) |
| `categories` (+ view `subcategories`) | User-defined, with parent for subcategories |
| `merchant_rules` | `user` rules and `learned` corrections |
| `budgets`, `financial_goals`, `goal_allocations` | Planning |
| `securities`, `market_prices`, `exchange_rates` | Shared reference/cache data (read-only for users) |
| `recurring_transactions`, `financial_snapshots`, `financial_plans`, `financial_insights`, `notifications` | Derived/persisted planning artifacts |
| `integration_tokens`, `integration_events` | Hashed ingestion tokens; ingestion log with idempotency index |
| `audit_logs` | Append-only per-user audit trail |
| views `account_balances`, `investment_positions`, `investment_accounts` | Derived from the ledger (security_invoker) |

`save_transaction(p_user, p_tx, p_entries, p_investment)` writes header + lines + investment details atomically (SECURITY INVOKER, RLS applies).

## Market data

Evaluated: Twelve Data, Alpha Vantage, Finnhub, Financial Modeling Prep, Yahoo (unofficial — rejected: no license).

**Chosen: Twelve Data** — single REST API for quotes, intraday + EOD history, symbol search, profile/statistics; documented licensing tiers; free Basic plan (8 credits/min, 800/day) for evaluation/personal use, paid business plans for commercial display. TASE coverage depends on plan. Quotes are labelled with source and time; missing data is hidden, never fabricated. Responses are memoized in-process and daily closes are persisted to `market_prices`. The key is server-only.

**FX: Bank of Israel** representative rates (public API, no key) — latest via `PublicApi/GetExchangeRates`, historical via the SDMX series service, cached in `exchange_rates`. If no rate is available the user is asked to enter one; for valuation the last known rate is used and flagged as stale.

## Background work

Insights are recomputed deterministically when pages load (cheap, idempotent, keyed). This avoids a scheduler dependency; a Vercel Cron hitting a refresh endpoint can be added for push notifications later.

## Demo mode

`MemoryUserStore` mirrors the Supabase store (ownership checks, balanced-ledger check, external-id uniqueness). Each demo visitor gets an isolated random user id in an httpOnly cookie. Seeded through the real services so the ledger is consistent.
