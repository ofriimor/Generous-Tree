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
