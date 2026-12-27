-- CutCube billing engine: billing periods, per-service allowance accounting,
-- lifetime Zen credit wallet and immutable payment receipts.
--
-- Rollback:
--   drop table if exists private.payment_receipts, private.zen_accounts,
--     private.account_period_usage, private.billing_periods cascade;

create table private.billing_periods (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('subscription', 'calendar')),
  plan text not null check (plan in ('none', 'go', 'pro')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  status text not null check (status in ('open', 'pending_close', 'closed')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check (period_end > period_start),
  unique (account_id, period_start)
);
create unique index one_open_period_per_account
  on private.billing_periods (account_id) where status = 'open';
create index billing_periods_account_dates_idx
  on private.billing_periods (account_id, period_start desc);

create table private.account_period_usage (
  period_id uuid not null references private.billing_periods(id) on delete cascade,
  service text not null references private.services(service),
  unit text not null,
  allowance_quantity numeric(18,6) not null default 0 check (allowance_quantity >= 0),
  consumed_quantity numeric(18,6) not null default 0 check (consumed_quantity >= 0),
  reserved_allowance_quantity numeric(18,6) not null default 0 check (reserved_allowance_quantity >= 0),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (period_id, service, unit),
  unique (period_id, service),
  constraint allowance_not_overcommitted check (
    consumed_quantity + reserved_allowance_quantity <= allowance_quantity
  )
);

create table private.zen_accounts (
  account_id uuid primary key references auth.users(id) on delete cascade,
  currency char(3) not null default 'USD' references private.currencies(code),
  balance_credits numeric(18,6) not null default 0 check (balance_credits >= 0),
  reserved_credits numeric(18,6) not null default 0 check (reserved_credits >= 0),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  constraint available_credits_nonnegative check (balance_credits - reserved_credits >= 0)
);

create table private.payment_receipts (
  id bigint generated always as identity primary key,
  dodo_payment_id text unique not null,
  dodo_customer_id text not null,
  account_id uuid not null references auth.users(id) on delete cascade,
  dodo_product_id text not null references private.zen_topup_products(dodo_product_id),
  amount_minor_units bigint not null check (amount_minor_units > 0),
  currency char(3) not null references private.currencies(code),
  zen_credits_issued numeric(18,6) not null check (zen_credits_issued > 0),
  billing_event_id text unique not null,
  received_at timestamptz not null default now()
);
create index payment_receipts_account_date_idx
  on private.payment_receipts (account_id, received_at, id);
