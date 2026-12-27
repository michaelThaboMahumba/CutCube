-- CutCube billing engine: commercial configuration, account state and the
-- dedicated least-privilege billing role.
--
-- Rollback:
--   drop trigger if exists bump_config_version on each config table;
--   drop function if exists private.bump_config_version();
--   drop table if exists private.zen_topup_products, private.product_plan_map,
--     private.subscription_event_status, private.account_overage_settings,
--     private.plan_service_entitlements, private.plan_allowances,
--     private.customer_service_rates, private.provider_cost_estimates,
--     private.provider_costs, private.plans, private.services,
--     private.currencies, private.account_state, private.account_locks,
--     private.billing_config_version cascade;
--   revoke all on schema private from cutcube_billing;
--   revoke cutcube_billing from postgres;
--   drop role if exists cutcube_billing;

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions;

-- NOLOGIN role assumed with SET LOCAL ROLE by authenticated Edge Functions
-- over the existing SUPABASE_DB_URL login. Never a direct connection login.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'cutcube_billing') then
    create role cutcube_billing nologin noinherit nocreaterole nosuperuser nobypassrls;
  end if;
end $$;
grant cutcube_billing to postgres;
grant usage on schema private to cutcube_billing;

create table private.currencies (
  code char(3) primary key,
  minor_unit_exponent smallint not null default 2 check (minor_unit_exponent between 0 and 4),
  rounding_mode text not null default 'half_up' check (rounding_mode in ('half_up', 'half_even')),
  created_at timestamptz not null default now()
);

create table private.services (
  service text primary key,
  unit text not null check (unit in ('seconds', 'characters', 'generations')),
  display_unit text not null,
  credit_precision smallint not null default 6 check (credit_precision between 0 and 8),
  active boolean not null default true
);

create table private.plans (
  plan text primary key check (plan in ('go', 'pro')),
  price_minor_units bigint not null check (price_minor_units > 0),
  currency char(3) not null references private.currencies(code),
  active boolean not null default true
);

create table private.plan_allowances (
  plan text not null references private.plans(plan),
  service text not null references private.services(service),
  unit text not null,
  allowance_quantity numeric(18,6) not null check (allowance_quantity > 0),
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  primary key (plan, service, effective_from),
  check (effective_to is null or effective_to > effective_from),
  constraint plan_allowances_no_overlap exclude using gist (
    (plan) with =, (service) with =,
    tstzrange(effective_from, effective_to, '[)') with &&
  )
);

create table private.plan_service_entitlements (
  plan text not null check (plan in ('go', 'pro', 'zen')),
  service text not null references private.services(service),
  enabled boolean not null default false,
  overage_to_zen boolean not null default false,
  max_operation_quantity numeric(18,6) not null check (max_operation_quantity > 0),
  max_input_tokens bigint check (max_input_tokens is null or max_input_tokens > 0),
  max_output_tokens bigint check (max_output_tokens is null or max_output_tokens > 0),
  primary key (plan, service),
  check (plan <> 'zen' or overage_to_zen = false)
);

create table private.account_overage_settings (
  account_id uuid not null references auth.users(id) on delete cascade,
  service text not null references private.services(service),
  enabled boolean not null default false,
  enabled_at timestamptz,
  primary key (account_id, service)
);

create table private.customer_service_rates (
  id bigint generated always as identity primary key,
  plan text not null check (plan = 'zen'),
  service text not null references private.services(service),
  unit text not null,
  zen_credits_per_unit numeric(20,10) not null check (zen_credits_per_unit >= 0),
  currency char(3) not null references private.currencies(code),
  effective_from timestamptz not null,
  effective_to timestamptz,
  check (effective_to is null or effective_to > effective_from),
  constraint customer_rates_no_overlap exclude using gist (
    (plan) with =, (service) with =, (unit) with =,
    tstzrange(effective_from, effective_to, '[)') with &&
  )
);

create table private.provider_cost_estimates (
  id bigint generated always as identity primary key,
  provider text not null,
  model text not null,
  unit text not null,
  currency char(3) not null references private.currencies(code),
  cost_per_unit numeric(18,8) not null check (cost_per_unit >= 0),
  effective_from timestamptz not null,
  effective_to timestamptz,
  check (effective_to is null or effective_to > effective_from),
  constraint provider_estimates_no_overlap exclude using gist (
    (provider) with =, (model) with =, (unit) with =,
    tstzrange(effective_from, effective_to, '[)') with &&
  )
);

create table private.provider_costs (
  id bigint generated always as identity primary key,
  provider text not null,
  model text not null,
  unit text not null,
  currency char(3) not null references private.currencies(code),
  cost_per_unit numeric(18,8) not null check (cost_per_unit >= 0),
  source text not null check (source in ('invoice', 'adjustment')),
  invoice_ref text,
  effective_from timestamptz not null,
  effective_to timestamptz,
  recorded_at timestamptz not null default now(),
  check (effective_to is null or effective_to > effective_from),
  constraint provider_costs_invoices_no_overlap exclude using gist (
    (provider) with =, (model) with =, (unit) with =,
    tstzrange(effective_from, effective_to, '[)') with &&
  ) where (source = 'invoice')
);

create table private.zen_topup_products (
  dodo_product_id text primary key,
  expected_amount_minor_units bigint not null check (expected_amount_minor_units > 0),
  currency char(3) not null references private.currencies(code),
  zen_credits_to_issue numeric(18,6) not null check (zen_credits_to_issue > 0),
  active boolean not null default false
);

create table private.product_plan_map (
  dodo_product_id text primary key,
  plan text not null references private.plans(plan),
  active boolean not null default true
);

create table private.subscription_event_status (
  event_type text primary key,
  canonical_status text not null check (canonical_status in
    ('active', 'past_due', 'on_hold', 'paused', 'cancelled', 'expired', 'failed')),
  prefer_payload_status boolean not null default false,
  event_precedence smallint not null default 50
);

create table private.rate_limit_policies (
  plan text not null check (plan in ('go', 'pro', 'zen', 'none')),
  service text not null references private.services(service),
  max_requests int not null check (max_requests > 0),
  window_seconds int not null check (window_seconds > 0),
  max_concurrent int not null check (max_concurrent > 0),
  primary key (plan, service)
);

create table private.account_locks (
  account_id uuid primary key references auth.users(id) on delete cascade
);

create table private.account_state (
  account_id uuid primary key references auth.users(id) on delete cascade,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

create table private.billing_config_version (
  id boolean primary key default true check (id),
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
insert into private.billing_config_version (id) values (true);

create or replace function private.bump_config_version()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  update private.billing_config_version
     set version = version + 1, updated_at = now()
   where id = true;
  return coalesce(new, old);
end;
$$;

-- Config changes invalidate cached pricing, allowances and entitlements.
do $$
declare t text;
begin
  foreach t in array array[
    'plans','plan_allowances','plan_service_entitlements',
    'customer_service_rates','provider_cost_estimates','provider_costs',
    'zen_topup_products','product_plan_map','subscription_event_status',
    'rate_limit_policies'
  ] loop
    execute format('create trigger %I_bump_config_version after insert or update or delete on private.%I for each row execute function private.bump_config_version()', t, t);
  end loop;
end $$;

insert into private.currencies (code, minor_unit_exponent, rounding_mode) values
  ('USD', 2, 'half_up');
insert into private.plans (plan, price_minor_units, currency) values
  ('go', 999, 'USD'), ('pro', 3000, 'USD');
insert into private.services (service, unit, display_unit, credit_precision) values
  ('transcription', 'seconds', 'minutes', 6),
  ('voiceover', 'characters', 'characters', 6),
  ('script_generation', 'generations', 'generations', 6);
insert into private.plan_service_entitlements
  (plan, service, enabled, overage_to_zen, max_operation_quantity, max_input_tokens, max_output_tokens) values
  ('go', 'transcription', true, false, 7200, null, null),
  ('go', 'voiceover', true, false, 10000, null, null),
  ('go', 'script_generation', true, false, 20, 6000, 2000),
  ('pro', 'transcription', true, false, 14400, null, null),
  ('pro', 'voiceover', true, false, 20000, null, null),
  ('pro', 'script_generation', true, false, 50, 12000, 4000),
  ('zen', 'transcription', true, false, 7200, null, null),
  ('zen', 'voiceover', true, false, 10000, null, null),
  ('zen', 'script_generation', false, false, 20, 6000, 2000);
insert into private.rate_limit_policies (plan, service, max_requests, window_seconds, max_concurrent) values
  ('go', 'transcription', 10, 60, 3), ('go', 'voiceover', 10, 60, 3), ('go', 'script_generation', 10, 60, 3),
  ('pro', 'transcription', 30, 60, 8), ('pro', 'voiceover', 30, 60, 8), ('pro', 'script_generation', 30, 60, 8),
  ('zen', 'transcription', 10, 60, 3), ('zen', 'voiceover', 10, 60, 3), ('zen', 'script_generation', 10, 60, 3),
  ('none', 'transcription', 5, 60, 1), ('none', 'voiceover', 5, 60, 1), ('none', 'script_generation', 5, 60, 1);

insert into private.subscription_event_status
  (event_type, canonical_status, prefer_payload_status, event_precedence) values
  ('subscription.active', 'active', false, 30),
  ('subscription.renewed', 'active', false, 30),
  ('subscription.updated', 'active', true, 30),
  ('subscription.plan_changed', 'active', true, 30),
  ('subscription.update_payment_method', 'active', true, 30),
  ('subscription.past_due', 'past_due', false, 40),
  ('subscription.paused', 'paused', false, 50),
  ('subscription.on_hold', 'on_hold', false, 60),
  ('subscription.cancelled', 'cancelled', false, 70),
  ('subscription.failed', 'failed', false, 80),
  ('subscription.expired', 'expired', false, 90);
