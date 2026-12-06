# עץ נדיב — Generous Tree

**הכסף שלך. העתיד שלך.**

A Hebrew-first, RTL personal finance web app (installable PWA) that brings everyday money management, investment tracking, goal planning and a grounded AI assistant into one place. It monitors and plans — it never moves money or places trades.

## What it does

| Area | Highlights |
|---|---|
| **הבית** | Net worth (liquid / invested / long-term / debt), change since month start, this month in numbers with a clearly-labelled projection, net-worth history (חודש → הכל), goal progress, one daily insight, recent activity, drafts to review, privacy toggle |
| **ניהול כסף** | Period filter (יום → כל התקופה + custom), summary vs previous period, interactive category donut (click → transactions), income vs category-stacked expenses, merchants / weekdays / month-thirds, recurring & subscriptions, unusual spending, searchable transaction history, CSV/bank import, CSV export, monthly budgets with gentle warnings, recommendations (dismiss / save / done) |
| **השקעות** | Portfolio value, cost, unrealized/realized P&L, dividends, daily change, value-vs-invested chart (1D…MAX), holdings with sorting, allocation by holding/type/sector/currency/account, educational concentration/FX/fee/overlap notes, per-security pages with quote, history and key stats when available |
| **היעדים שלי** | Goals for 6m / 1y / 3y / 5y / 10y / custom, required monthly contribution, expected completion, feasibility, priority-based allocation and conflict detection, tree-growth timeline, scenario simulator (conservative / baseline / optimistic) with every assumption editable |
| **העוזר שלי** | Hebrew assistant with typed, read-only tools over the user's ledger; numbers always come from deterministic code; changes are proposals the user confirms. Works in a calculated mode without any AI provider |
| **Onboarding** | 8-step conversational flow → personal financial plan where every number is explained (`/plan`) |
| **Apple Pay** | iOS Shortcuts Wallet/Transaction automation → `POST /api/transactions/ingest` with per-user revocable tokens, idempotency, rate limiting and audit log. Setup page: `/settings/apple-pay` |
| **Bit** | Fast manual entry (amount, recipient, category) with automatic category suggestion |

## Tech stack

Next.js 15 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Recharts · Framer Motion · Zod · decimal.js · Supabase (Postgres + Auth + RLS) · Vitest · Playwright. Font: Rubik (OFL) — see [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) for the licensing decision on Mitzmutz/Krisper.

## Local setup

```bash
npm install
cp .env.example .env.local     # fill in what you have; everything is optional for demo mode
npm run dev                     # http://localhost:3000
```

Without Supabase variables the app runs in **demo mode**: an in-memory store per visitor, seeded with clearly-labelled synthetic data (or empty, to try onboarding). Nothing is persisted.

## Environment variables

See [.env.example](.env.example). Summary:

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | for real accounts | Auth + database (RLS enforced) |
| `SUPABASE_SERVICE_ROLE_KEY` | for Apple Pay ingestion, account deletion, data caching | Server-only |
| `NEXT_PUBLIC_APP_URL` | recommended | Public URL for auth redirects and the ingestion endpoint |
| `AI_PROVIDER`, `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`, `*_MODEL`, `AI_MONTHLY_TOKEN_BUDGET` | optional | AI categorization fallback + assistant |
| `TWELVE_DATA_API_KEY` | optional | Quotes, history, fundamentals |
| `INGEST_RATE_LIMIT_PER_HOUR`, `INGEST_TOKEN_PEPPER` | optional | Ingestion hardening |
| `DEMO_MODE` | optional | Force demo mode |

## Database setup

1. Create a Supabase project.
2. Apply migrations in order: `supabase/migrations/*.sql` (Supabase CLI: `supabase db push`, or paste into the SQL editor).
3. Auth → URL configuration: add `https://<your-domain>/auth/callback` as a redirect URL.
4. Set the env vars above.

The schema is documented in [ARCHITECTURE.md](ARCHITECTURE.md#database).

## AI provider setup

Set `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` (or `openai` + `OPENAI_API_KEY`). The AI is used for (1) categorizing transactions that deterministic rules could not classify and (2) the assistant's language. All calculations stay deterministic; if the provider is down or unset, everything still works.

## Market data provider setup

Create a free key at Twelve Data and set `TWELVE_DATA_API_KEY`. The free Basic plan (8 credits/min, 800/day) is for evaluation and personal use; a commercial product serving other users needs a paid business plan. Exchange rates come from the Bank of Israel public API (no key). Details: [ARCHITECTURE.md](ARCHITECTURE.md#market-data).

## Apple Pay integration setup

See [APPLE_PAY_INTEGRATION.md](APPLE_PAY_INTEGRATION.md) and the in-app guide at `/settings/apple-pay`.

## Testing

```bash
npm run lint && npm run typecheck
npm test                 # Vitest: ledger invariants, portfolio, goals, plan, categorization, ingestion, CSV, demo seed
npm run build
npm run test:e2e         # Playwright (demo mode): RTL, onboarding, quick add, navigation, assistant, ingestion auth
```

## Deployment (Vercel)

1. Import the GitHub repo in Vercel (framework preset: Next.js).
2. Add the environment variables (Production + Preview).
3. Deploy. Without Supabase variables the deployment runs in demo mode.

## Known limitations

See [PROJECT_STATUS.md](PROJECT_STATUS.md#known-limitations). The most important: Apple Pay capture depends on Apple's Wallet automation (iOS 17+, physical Apple Pay, issuer notifications); no Israeli open-banking integration is implemented yet; market data requires a provider key; TASE securities depend on the provider plan.

> עץ נדיב אינו יועץ פיננסי או יועץ השקעות מורשה. המידע באפליקציה נועד לעזור לחשוב ולתכנן.
