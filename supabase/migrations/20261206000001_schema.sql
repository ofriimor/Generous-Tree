-- עץ נדיב — core schema
-- Every user-owned table carries user_id and is protected by row-level security.
-- Monetary values are numeric (never float). Balances and positions are views
-- derived from the ledger: there is exactly one source of financial truth.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Profiles & preferences (auth.users is the users table)
-- ---------------------------------------------------------------------------
create table public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  age smallint check (age is null or (age between 13 and 120)),
  employment text,
  preferred_currency char(3) not null default 'ILS',
  grammatical_gender text not null default 'neutral' check (grammatical_gender in ('f','m','neutral')),
  situation text,
  improvement_areas text[] not null default '{}',
  income jsonb not null default '{}'::jsonb,
  expenses jsonb not null default '{}'::jsonb,
  personality jsonb not null default '{}'::jsonb,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.financial_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  privacy_mode boolean not null default false,
  ai_enabled boolean not null default true,
  insight_preferences jsonb not null default '{}'::jsonb,
  notification_preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  type text not null check (type in ('checking','savings','cash','credit_card','brokerage','pension','education_fund','loan','other_asset','other_liability')),
  currency char(3) not null default 'ILS',
  is_archived boolean not null default false,
  settlement_day smallint check (settlement_day is null or settlement_day between 1 and 31),
  linked_account_id uuid references public.accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index accounts_user_idx on public.accounts(user_id);

-- ---------------------------------------------------------------------------
-- Categories (subcategories are categories with a parent)
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  icon text not null default 'circle',
  color text not null default '#97ACC8' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  kind text not null default 'expense' check (kind in ('expense','income')),
  is_essential boolean not null default false,
  parent_id uuid references public.categories(id) on delete cascade,
  sort_order int not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index categories_user_idx on public.categories(user_id);
create view public.subcategories with (security_invoker = true) as
  select * from public.categories where parent_id is not null;

-- ---------------------------------------------------------------------------
-- Securities & market data (shared reference data)
-- ---------------------------------------------------------------------------
create table public.securities (
  id uuid primary key default gen_random_uuid(),
  symbol text not null unique check (symbol ~ '^[A-Z0-9.\-:]{1,20}$'),
  name text not null,
  type text not null default 'stock' check (type in ('stock','etf','fund','bond','crypto','other')),
  currency char(3) not null default 'USD',
  exchange text,
  sector text,
  country text,
  created_at timestamptz not null default now()
);

create table public.market_prices (
  symbol text not null,
  date date not null,
  close numeric(20,6) not null check (close > 0),
  source text not null,
  fetched_at timestamptz not null default now(),
  primary key (symbol, date)
);

create table public.exchange_rates (
  currency char(3) not null,
  date date not null,
  rate_to_ils numeric(20,8) not null check (rate_to_ils > 0),
  source text not null,
  fetched_at timestamptz not null default now(),
  primary key (currency, date)
);

-- ---------------------------------------------------------------------------
-- Transactions & ledger
-- ---------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('expense','income','transfer','refund','balance_adjustment','investment_buy','investment_sell','dividend','investment_fee','investment_opening','stock_split')),
  status text not null default 'posted' check (status in ('posted','draft')),
  occurred_at timestamptz not null,
  amount numeric(20,4) not null,
  currency char(3) not null default 'ILS',
  fx_rate numeric(20,8) not null default 1 check (fx_rate > 0),
  merchant text check (merchant is null or length(merchant) <= 120),
  notes text check (notes is null or length(notes) <= 500),
  category_id uuid references public.categories(id) on delete set null,
  subcategory_id uuid references public.categories(id) on delete set null,
  payment_method text check (payment_method is null or payment_method in ('debit_card','credit_card','apple_pay','bit','cash','bank_transfer','standing_order','other')),
  account_id uuid references public.accounts(id) on delete restrict,
  counter_account_id uuid references public.accounts(id) on delete restrict,
  counter_amount numeric(20,4),
  counter_currency char(3),
  source text not null default 'manual' check (source in ('manual','apple_pay_shortcut','csv_import','onboarding','assistant','system')),
  external_id text,
  categorization_confidence real check (categorization_confidence is null or categorization_confidence between 0 and 1),
  categorization_method text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind in ('balance_adjustment','stock_split') or amount >= 0)
);
create index transactions_user_date_idx on public.transactions(user_id, occurred_at desc);
create unique index transactions_external_idx on public.transactions(user_id, source, external_id) where external_id is not null;

create table public.investment_transactions (
  transaction_id uuid primary key references public.transactions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  security_id uuid not null references public.securities(id),
  symbol text not null,
  quantity numeric(28,10) not null check (quantity >= 0),
  price numeric(20,6) not null check (price >= 0),
  fee numeric(20,4) not null default 0 check (fee >= 0),
  split_from numeric(20,6),
  split_to numeric(20,6)
);
create index investment_transactions_user_idx on public.investment_transactions(user_id);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete restrict,
  nominal text check (nominal in ('expense','income','opening_equity','balance_adjustment','realized_gain','dividend_income','investment_fee')),
  bucket text not null default 'cash' check (bucket in ('cash','holdings')),
  amount numeric(20,4) not null,
  currency char(3) not null,
  amount_base numeric(20,4) not null,
  category_id uuid references public.categories(id) on delete set null,
  occurred_at timestamptz not null,
  check ((account_id is null) <> (nominal is null))
);
create index ledger_entries_user_date_idx on public.ledger_entries(user_id, occurred_at);
create index ledger_entries_tx_idx on public.ledger_entries(transaction_id);
create index ledger_entries_account_idx on public.ledger_entries(account_id);

-- Double-entry guarantee: entries of each transaction must sum to exactly zero.
create or replace function public.assert_transaction_balanced() returns trigger
language plpgsql as $$
declare
  v_tx uuid := coalesce(new.transaction_id, old.transaction_id);
  v_sum numeric;
begin
  if not exists (select 1 from public.transactions where id = v_tx) then
    return null; -- transaction deleted (cascade)
  end if;
  select coalesce(sum(amount_base), 0) into v_sum from public.ledger_entries where transaction_id = v_tx;
  if v_sum <> 0 then
    raise exception 'ledger not balanced for transaction % (sum=%)', v_tx, v_sum;
  end if;
  return null;
end $$;

create constraint trigger ledger_balanced
  after insert or update or delete on public.ledger_entries
  deferrable initially deferred
  for each row execute function public.assert_transaction_balanced();

-- Derived views (never stored separately)
create view public.account_balances with (security_invoker = true) as
  select a.id as account_id, a.user_id,
         coalesce(sum(e.amount) filter (where e.bucket = 'cash' and e.currency = a.currency), 0)
           + coalesce(sum(e.amount_base) filter (where e.bucket = 'cash' and e.currency <> a.currency), 0) as cash_balance,
         coalesce(sum(e.amount_base) filter (where e.bucket = 'cash'), 0) as cash_balance_base,
         coalesce(sum(e.amount_base) filter (where e.bucket = 'holdings'), 0) as holdings_cost_base
  from public.accounts a
  left join public.ledger_entries e on e.account_id = a.id
  group by a.id, a.user_id;

create view public.investment_accounts with (security_invoker = true) as
  select * from public.accounts where type = 'brokerage';

create view public.investment_positions with (security_invoker = true) as
  select t.user_id, coalesce(t.counter_account_id, t.account_id) as account_id, it.security_id, it.symbol,
         sum(case t.kind when 'investment_buy' then it.quantity when 'investment_opening' then it.quantity
                         when 'investment_sell' then -it.quantity else 0 end) as quantity_before_splits
  from public.transactions t
  join public.investment_transactions it on it.transaction_id = t.id
  where t.status = 'posted'
  group by 1, 2, 3, 4;

-- ---------------------------------------------------------------------------
-- Planning
-- ---------------------------------------------------------------------------
create table public.merchant_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pattern text not null check (length(pattern) between 1 and 80),
  match_type text not null default 'exact' check (match_type in ('exact','contains')),
  category_id uuid not null references public.categories(id) on delete cascade,
  subcategory_id uuid references public.categories(id) on delete set null,
  origin text not null default 'learned' check (origin in ('user','learned')),
  hits int not null default 1,
  updated_at timestamptz not null default now(),
  unique (user_id, pattern, origin)
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  amount numeric(20,2) not null check (amount >= 0),
  month date,
  unique (user_id, category_id, month)
);

create table public.financial_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  icon text not null default 'target',
  target_amount numeric(20,2) not null check (target_amount > 0),
  target_date date not null,
  horizon text not null default 'custom' check (horizon in ('6m','1y','3y','5y','10y','custom')),
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  monthly_contribution numeric(20,2) not null default 0 check (monthly_contribution >= 0),
  inflation_adjusted boolean not null default false,
  status text not null default 'active' check (status in ('active','achieved','paused')),
  created_at timestamptz not null default now()
);

-- Earmarked savings per goal. A goal's allocated amount is the sum of its rows.
create table public.goal_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null references public.financial_goals(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete set null,
  amount numeric(20,2) not null check (amount >= 0),
  created_at timestamptz not null default now()
);

create table public.recurring_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  merchant_key text not null,
  label text not null,
  category_id uuid references public.categories(id) on delete set null,
  expected_amount numeric(20,2),
  cadence text not null default 'monthly',
  is_subscription boolean not null default false,
  confirmed boolean not null default false,
  unique (user_id, merchant_key)
);

create table public.financial_snapshots (
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  net_worth numeric(20,2) not null,
  liquid numeric(20,2) not null,
  invested numeric(20,2) not null,
  liabilities numeric(20,2) not null,
  primary key (user_id, date)
);

create table public.financial_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  generated_at timestamptz not null default now(),
  data jsonb not null
);

create table public.financial_insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  type text not null,
  severity text not null check (severity in ('info','positive','attention')),
  title text not null,
  detected text not null,
  why_it_matters text not null,
  action text not null,
  estimated_monthly_impact numeric(20,2),
  goal_id uuid references public.financial_goals(id) on delete set null,
  status text not null default 'new' check (status in ('new','saved','dismissed','completed')),
  created_at timestamptz not null default now(),
  unique (user_id, key)
);

-- ---------------------------------------------------------------------------
-- Integrations, notifications, audit
-- ---------------------------------------------------------------------------
create table public.integration_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Apple Pay',
  token_hash text not null unique,
  prefix text not null,
  default_account_id uuid references public.accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz
);

create table public.integration_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_id uuid not null references public.integration_tokens(id) on delete cascade,
  idempotency_key text not null,
  status text not null check (status in ('accepted','duplicate','rejected')),
  transaction_id uuid references public.transactions(id) on delete set null,
  message text,
  received_at timestamptz not null default now()
);
create unique index integration_events_idem_idx on public.integration_events(user_id, idempotency_key) where status = 'accepted';
create index integration_events_token_time_idx on public.integration_events(token_id, received_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  insight_id uuid references public.financial_insights(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  entity text not null,
  entity_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_user_idx on public.audit_logs(user_id, created_at desc);
