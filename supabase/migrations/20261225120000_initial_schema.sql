-- CutCube: initial schema, grants and row-level security.
--
-- Every table exposed through the Data API (schema `public`) has RLS enabled
-- here in the first migration. Client policies use `(select auth.uid())` only.
-- Billing and usage counters are server-written: client roles get SELECT on
-- their own rows, never INSERT/UPDATE/DELETE.
--
-- Rollback:
--   drop trigger if exists on_auth_user_created on auth.users;
--   drop table if exists public.usage_counters, public.billing_events,
--     public.subscriptions, public.profiles, private.rate_limit_hits cascade;
--   drop function if exists private.handle_new_auth_user();
--   drop function if exists private.touch_updated_at();
--   drop schema if exists private cascade;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_updated_at() from public;
-- Needed because Postgres checks EXECUTE on a trigger function for the user
-- running the triggering statement (authenticated updating their profile).
grant execute on function private.touch_updated_at() to authenticated, service_role;

-- Profiles: one row per Supabase Auth user. `id` never changes, so an
-- anonymous account that links an email keeps its profile and all its data.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 120),
  dodo_customer_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
-- Column-level grants keep the billing identity out of client reach.
grant insert (id, display_name) on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function private.touch_updated_at();

create policy "profiles_select_own"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_insert_own"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Create a profile as soon as Auth creates the user (anonymous or permanent).
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_auth_user() from public, anon, authenticated;
grant execute on function private.handle_new_auth_user() to service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant execute on function private.handle_new_auth_user() to supabase_auth_admin';
  end if;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- Subscriptions: mirrored only from verified Dodo webhooks, one current
-- subscription per user. `plan` is written server-side from a product-id map;
-- `effective_plan` is derived from status + access_until.
create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dodo_subscription_id text unique,
  dodo_customer_id text,
  product_id text,
  plan text not null default 'free' check (plan in ('free', 'creator', 'studio')),
  status text not null default 'none'
    check (status in ('none', 'active', 'past_due', 'on_hold', 'paused',
                      'cancelled', 'expired', 'failed')),
  cancel_at_next_billing_date boolean not null default false,
  access_until timestamptz,
  next_billing_date timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  last_event_at timestamptz,
  last_webhook_id text,
  raw_payload jsonb,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;

create trigger subscriptions_touch_updated_at
  before update on public.subscriptions
  for each row execute function private.touch_updated_at();

create policy "subscriptions_select_own"
  on public.subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

-- Raw Dodo webhook log. `webhook_id` (the Standard Webhooks `webhook-id`
-- header) is the idempotency key: its UNIQUE constraint makes a replay a no-op
-- when the claim and state change happen in the same transaction.
create table public.billing_events (
  webhook_id text primary key,
  event_type text not null,
  user_id uuid references auth.users(id) on delete set null,
  event_timestamp timestamptz,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;
-- No policies at all: the raw billing log is server-only.

create index billing_events_user_id_idx
  on public.billing_events (user_id, received_at desc);

-- Per-user, per-billing-period usage counters. Clients can read their own
-- counters but can never write to them; only the server-side RPC does.
create table public.usage_counters (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  feature text not null check (feature in ('cloud_ai', 'voiceover')),
  count integer not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_start, feature)
);

alter table public.usage_counters enable row level security;
revoke all on public.usage_counters from anon, authenticated;
grant select on public.usage_counters to authenticated;

create trigger usage_counters_touch_updated_at
  before update on public.usage_counters
  for each row execute function private.touch_updated_at();

create policy "usage_counters_select_own"
  on public.usage_counters for select to authenticated
  using ((select auth.uid()) = user_id);

-- Short-window rate-limit hits, in the unexposed `private` schema. RLS is
-- enabled as defence in depth; only service_role can read or write it.
create table private.rate_limit_hits (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  feature text not null check (feature in ('cloud_ai', 'voiceover')),
  hit_at timestamptz not null default now()
);

alter table private.rate_limit_hits enable row level security;
revoke all on private.rate_limit_hits from public, anon, authenticated;
grant all on private.rate_limit_hits to service_role;

create index rate_limit_hits_lookup_idx
  on private.rate_limit_hits (user_id, feature, hit_at);
