-- עץ נדיב: full database setup (schema + security). Paste into Supabase → SQL Editor → Run, once.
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

-- Row-level security and atomic write functions.

-- ---------------------------------------------------------------------------
-- Ownership guard: referenced accounts/categories/goals must belong to the same user.
-- ---------------------------------------------------------------------------
create or replace function public.owns_account(p_account uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_account is null or exists (select 1 from public.accounts where id = p_account and user_id = p_user)
$$;

create or replace function public.owns_category(p_category uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_category is null or exists (select 1 from public.categories where id = p_category and user_id = p_user)
$$;

create or replace function public.owns_goal(p_goal uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_goal is null or exists (select 1 from public.financial_goals where id = p_goal and user_id = p_user)
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'user_profiles','financial_preferences','accounts','categories','transactions','investment_transactions',
    'ledger_entries','merchant_rules','budgets','financial_goals','goal_allocations','recurring_transactions',
    'financial_snapshots','financial_plans','financial_insights','integration_tokens','integration_events',
    'notifications','audit_logs','securities','market_prices','exchange_rates'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- Simple owner-only tables
do $$
declare t text;
begin
  foreach t in array array[
    'user_profiles','financial_preferences','financial_snapshots','financial_plans','recurring_transactions','notifications'
  ] loop
    execute format('create policy owner_all on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

create policy owner_all on public.accounts for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_account(linked_account_id, auth.uid()));

create policy owner_all on public.categories for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_category(parent_id, auth.uid()));

create policy owner_all on public.transactions for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and public.owns_account(account_id, auth.uid())
    and public.owns_account(counter_account_id, auth.uid())
    and public.owns_category(category_id, auth.uid())
    and public.owns_category(subcategory_id, auth.uid())
  );

create policy owner_all on public.investment_transactions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.transactions t where t.id = transaction_id and t.user_id = auth.uid()));

create policy owner_all on public.ledger_entries for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and public.owns_account(account_id, auth.uid())
    and public.owns_category(category_id, auth.uid())
    and exists (select 1 from public.transactions t where t.id = transaction_id and t.user_id = auth.uid())
  );

create policy owner_all on public.merchant_rules for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_category(category_id, auth.uid()) and public.owns_category(subcategory_id, auth.uid()));

create policy owner_all on public.budgets for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_category(category_id, auth.uid()));

create policy owner_all on public.financial_goals for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy owner_all on public.goal_allocations for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_goal(goal_id, auth.uid()) and public.owns_account(account_id, auth.uid()));

create policy owner_all on public.financial_insights for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.owns_goal(goal_id, auth.uid()));

create policy owner_all on public.integration_tokens for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.owns_account(default_account_id, auth.uid()));

-- Users may read their own ingestion log; only the server (service role) writes it.
create policy owner_read on public.integration_events for select to authenticated using (user_id = auth.uid());

-- Audit log: users read their own entries and may append; never update/delete.
create policy owner_read on public.audit_logs for select to authenticated using (user_id = auth.uid());
create policy owner_append on public.audit_logs for insert to authenticated with check (user_id = auth.uid());

-- Shared reference data: readable by signed-in users; securities may be added (not changed).
create policy read_all on public.securities for select to authenticated using (true);
create policy insert_new on public.securities for insert to authenticated with check (true);
create policy read_all on public.market_prices for select to authenticated using (true);
create policy read_all on public.exchange_rates for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Atomic transaction write: header + ledger lines + investment details.
-- SECURITY INVOKER: RLS applies to every statement. The service role (used
-- only by the authenticated ingestion endpoint) may write for p_user.
-- ---------------------------------------------------------------------------
create or replace function public.save_transaction(p_user uuid, p_tx jsonb, p_entries jsonb, p_investment jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid := (p_tx->>'id')::uuid;
  r public.transactions;
begin
  if auth.uid() is not null and auth.uid() <> p_user then
    raise exception 'forbidden';
  end if;
  if auth.uid() is null and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'not authenticated';
  end if;
  if (p_tx->>'user_id')::uuid <> p_user then
    raise exception 'user mismatch';
  end if;

  r := jsonb_populate_record(null::public.transactions, p_tx);

  insert into public.transactions as t (
    id, user_id, kind, status, occurred_at, amount, currency, fx_rate, merchant, notes, category_id, subcategory_id,
    payment_method, account_id, counter_account_id, counter_amount, counter_currency, source, external_id,
    categorization_confidence, categorization_method, created_at, updated_at)
  values (
    r.id, r.user_id, r.kind, r.status, r.occurred_at, r.amount, r.currency, r.fx_rate, r.merchant, r.notes, r.category_id, r.subcategory_id,
    r.payment_method, r.account_id, r.counter_account_id, r.counter_amount, r.counter_currency, r.source, r.external_id,
    r.categorization_confidence, r.categorization_method, coalesce(r.created_at, now()), now())
  on conflict (id) do update set
    kind = excluded.kind, status = excluded.status, occurred_at = excluded.occurred_at, amount = excluded.amount,
    currency = excluded.currency, fx_rate = excluded.fx_rate, merchant = excluded.merchant, notes = excluded.notes,
    category_id = excluded.category_id, subcategory_id = excluded.subcategory_id, payment_method = excluded.payment_method,
    account_id = excluded.account_id, counter_account_id = excluded.counter_account_id, counter_amount = excluded.counter_amount,
    counter_currency = excluded.counter_currency, categorization_confidence = excluded.categorization_confidence,
    categorization_method = excluded.categorization_method, updated_at = now()
  where t.user_id = p_user;

  if not exists (select 1 from public.transactions where id = v_id and user_id = p_user) then
    raise exception 'forbidden';
  end if;

  delete from public.ledger_entries where transaction_id = v_id;
  delete from public.investment_transactions where transaction_id = v_id;

  insert into public.ledger_entries (transaction_id, user_id, account_id, nominal, bucket, amount, currency, amount_base, category_id, occurred_at)
  select v_id, p_user, x.account_id, x.nominal, x.bucket, x.amount, x.currency, x.amount_base, x.category_id, r.occurred_at
  from jsonb_to_recordset(coalesce(p_entries, '[]'::jsonb))
    as x(account_id uuid, nominal text, bucket text, amount numeric, currency char(3), amount_base numeric, category_id uuid);

  if p_investment is not null and jsonb_typeof(p_investment) = 'object' then
    insert into public.investment_transactions (transaction_id, user_id, security_id, symbol, quantity, price, fee, split_from, split_to)
    values (v_id, p_user, (p_investment->>'security_id')::uuid, p_investment->>'symbol', (p_investment->>'quantity')::numeric,
            (p_investment->>'price')::numeric, coalesce((p_investment->>'fee')::numeric, 0),
            (p_investment->>'split_from')::numeric, (p_investment->>'split_to')::numeric);
  end if;

  return v_id;
end $$;

revoke all on function public.save_transaction(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_transaction(uuid, jsonb, jsonb, jsonb) to authenticated, service_role;

-- Account deletion helper: removes all of the caller's data (auth user is removed by the server).
create or replace function public.delete_my_financial_data() returns void
language plpgsql security invoker set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from public.ledger_entries where user_id = auth.uid();
  delete from public.transactions where user_id = auth.uid();
end $$;
grant execute on function public.delete_my_financial_data() to authenticated;
