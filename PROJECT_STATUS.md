# Project status

_Last updated: 2026-12-06_

## Completed

- [x] Deployed to Vercel: https://generous-tree.vercel.app (demo mode)

- [x] Discovery: repo was empty; Apple Pay (Wallet/Transaction automation) feasibility; font licensing (Mitzmutz & Krisper are commercial → Rubik); market data (Twelve Data) and FX (Bank of Israel) selection
- [x] Design tokens, RTL foundations, UI primitives, mobile bottom nav + desktop sidebar, quick-add sheet, PWA (manifest, icons, static-only service worker, offline page)
- [x] Double-entry ledger with decimal arithmetic; DB trigger enforcing balance; atomic save RPC
- [x] Supabase schema + RLS (forced) on every table; ownership checks on references
- [x] Auth (Supabase) + demo mode (in-memory, synthetic data, per-visitor isolation)
- [x] 8-step onboarding → explained financial plan (`/plan`), editable/regenerable
- [x] Home dashboard, money management (periods, charts, analysis, transactions, CSV import/export, budgets, recommendations)
- [x] Investments: accounting (buy/sell/dividend/fee/opening/split, avg cost, FX), portfolio views, allocation, educational notes, security pages
- [x] Goals (6m–10y + custom), feasibility, allocation conflicts, growth timeline, 3-scenario simulator
- [x] Hybrid categorization with merchant learning + schema-validated AI fallback
- [x] Deterministic insights engine with opt-out per type
- [x] AI assistant: typed tools, provider-independent (Anthropic/OpenAI), confirmed proposals, calculated fallback
- [x] Apple Pay ingestion endpoint + setup page (tokens, test, status, log, troubleshooting, revocation)
- [x] Bit manual quick entry
- [x] Settings: profile, accounts, categories, insights, AI, privacy mode, export, account deletion
- [x] Docs, CI workflow

## Test results

- Unit (Vitest): **55 passed** — ledger invariants, portfolio, goals, plan, categorization, CSV, ingestion security, demo seed
- E2E (Playwright, mobile + desktop, production build in demo mode): **14 passed**
- `eslint`: 0 errors · `tsc --noEmit`: clean · `next build`: success

## Architectural decisions

- Ledger lines + transaction headers are both stored; balances/positions are always derived.
- Investments: average-cost method; later sales re-posted on edits to earlier lots.
- Holdings valued at cost when no quote exists (flagged) — prices are never invented.
- Insights recomputed on page load (deterministic, keyed) instead of a scheduler.
- Rubik instead of commercial fonts; drop-in slot for a licensed brand font.

## Outstanding / next

- Production Supabase project (database + real accounts); until then the live site runs in demo mode
- Push notifications for insights (Web Push + Vercel Cron)
- Receipt scanning; authorized open-banking / Bit connectors (architecture ready via `source` + `external_id`)
- Per-user persisted AI usage accounting (currently per-process budget + audit log)
- Dark mode

## Known limitations

- Apple Pay automation exposes only merchant/amount/card/name, needs iOS 17+, fires only for in-person Apple Pay taps and depends on issuer notifications; some Israeli cards may not trigger it reliably.
- Twelve Data free plan: rate-limited and licensed for evaluation/personal use; TASE securities need a higher plan. Without a key, holdings show at cost and intraday charts are unavailable.
- Foreign-currency cash balances use historical rates for entries posted in another currency.
- Demo mode keeps data in server memory. The synthetic demo is rebuilt deterministically on any instance, but changes you make (and a from-scratch demo onboarding, and Apple Pay test events) can be lost when Vercel routes a request to another instance. Real persistence needs Supabase.
- Ledger data is loaded per request; very large histories (tens of thousands of transactions) would warrant SQL-side aggregation.
