-- CutCube billing engine: idempotency, period-pinned reservations, append-only
-- ledgers, mutable reversal bounds, rollups and transactional outbox.
--
-- Rollback:
--   drop table if exists private.outbox_events, private.project_usage_rollup,
--     private.zen_ledger, private.usage_settlement_state, private.usage_ledger,
--     private.usage_reservations, private.idempotency_records cascade;
--   drop function if exists private.forbid_ledger_mutation();
--   alter table private.rate_limit_hits drop column if exists account_id, drop column if exists service;

create or replace function private.forbid_ledger_mutation()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  raise exception 'Financial ledger is append-only (%)', tg_table_name
    using errcode = '42501';
end;
$$;

create table private.idempotency_records (
  account_id uuid not null references auth.users(id) on delete cascade,
  operation text not null check (operation in
    ('reserve', 'settle', 'release', 'reverse', 'provider_cost_adjustment', 'zen_topup')),
  idempotency_key text not null,
  request_fingerprint text not null,
  receipt jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (account_id, operation, idempotency_key)
);

create table private.usage_reservations (
  id bigint generated always as identity primary key,
  account_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  idempotency_key text not null,
  request_fingerprint text not null,
  period_id uuid not null references private.billing_periods(id),
  project_id text, -- advisory attribution only, never an entitlement account
  service text not null references private.services(service),
  unit text not null,
  provider text,
  model text,
  billing_allocation text not null check (billing_allocation in ('allowance', 'monetary', 'mixed')),
  requested_quantity numeric(18,6) not null check (requested_quantity > 0),
  reserved_allowance_quantity numeric(18,6) not null default 0 check (reserved_allowance_quantity >= 0),
  reserved_zen_quantity numeric(18,6) not null default 0 check (reserved_zen_quantity >= 0),
  reserved_zen_credits numeric(18,6) not null default 0 check (reserved_zen_credits >= 0),
  reserved_zen_rate_snapshot numeric(20,10) not null default 0 check (reserved_zen_rate_snapshot >= 0),
  provider_limits jsonb not null default '{}'::jsonb,
  actual_quantity numeric(18,6) check (actual_quantity is null or actual_quantity >= 0),
  actual_allowance_quantity numeric(18,6) check (actual_allowance_quantity is null or actual_allowance_quantity >= 0),
  actual_zen_quantity numeric(18,6) check (actual_zen_quantity is null or actual_zen_quantity >= 0),
  actual_zen_credits numeric(18,6) check (actual_zen_credits is null or actual_zen_credits >= 0),
  provider_reported_usage jsonb,
  status text not null check (status in ('reserved', 'settled', 'released', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  settled_at timestamptz,
  receipt jsonb,
  unique (account_id, id),
  unique (account_id, request_id),
  unique (account_id, idempotency_key),
  constraint reservation_allocation_math check (
    reserved_allowance_quantity + reserved_zen_quantity = requested_quantity
    and ((billing_allocation = 'allowance' and reserved_zen_quantity = 0 and reserved_zen_credits = 0)
      or (billing_allocation = 'monetary' and reserved_allowance_quantity = 0 and reserved_zen_quantity > 0)
      or (billing_allocation = 'mixed' and reserved_allowance_quantity > 0 and reserved_zen_quantity > 0))
  )
);
create index reservations_active_idx
  on private.usage_reservations (account_id, expires_at) where status = 'reserved';
create index reservations_period_idx
  on private.usage_reservations (period_id, status);

create table private.usage_ledger (
  id bigint generated always as identity primary key,
  entry_type text not null check (entry_type in
    ('settlement', 'reversal', 'provider_cost_adjustment')),
  reservation_id bigint not null,
  account_id uuid not null,
  project_id text,
  period_id uuid not null references private.billing_periods(id),
  service text not null references private.services(service),
  unit text not null,
  provider text,
  model text,
  input_tokens bigint,
  output_tokens bigint,
  quantity numeric(18,6) not null,
  allowance_quantity numeric(18,6) not null default 0,
  zen_quantity numeric(18,6) not null default 0,
  charge_source text not null check (charge_source in ('allowance', 'zen', 'mixed')),
  zen_credits_deducted numeric(18,6) not null default 0,
  attributed_money_minor_units bigint not null default 0,
  receipt_allocations jsonb not null default '[]'::jsonb,
  provider_cost_usd numeric(18,8) not null default 0,
  provider_cost_adjustment_usd numeric(18,8) not null default 0,
  provider_cost_record_id bigint references private.provider_costs(id),
  original_entry_id bigint references private.usage_ledger(id),
  reason text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  foreign key (account_id, reservation_id)
    references private.usage_reservations(account_id, id),
  constraint ledger_entry_sign_rules check (
    (entry_type = 'settlement' and quantity >= 0 and allowance_quantity >= 0
      and zen_quantity >= 0 and zen_credits_deducted >= 0
      and attributed_money_minor_units >= 0 and provider_cost_usd >= 0
      and provider_cost_adjustment_usd = 0 and original_entry_id is null)
    or (entry_type = 'reversal' and quantity <= 0 and allowance_quantity <= 0
      and zen_quantity <= 0 and zen_credits_deducted <= 0
      and attributed_money_minor_units <= 0 and provider_cost_usd = 0
      and provider_cost_adjustment_usd = 0 and original_entry_id is not null)
    or (entry_type = 'provider_cost_adjustment' and quantity = 0
      and allowance_quantity = 0 and zen_quantity = 0
      and zen_credits_deducted = 0 and attributed_money_minor_units = 0
      and provider_cost_usd = 0 and provider_cost_adjustment_usd <> 0
      and original_entry_id is not null)
  ),
  constraint ledger_charge_source_components check (
    (charge_source = 'allowance' and zen_quantity = 0
      and zen_credits_deducted = 0 and attributed_money_minor_units = 0)
    or (charge_source = 'zen' and allowance_quantity = 0
      and zen_quantity = quantity)
    or (charge_source = 'mixed' and allowance_quantity <> 0 and zen_quantity <> 0
      and sign(allowance_quantity) = sign(zen_quantity)
      and allowance_quantity + zen_quantity = quantity)
  )
);
create unique index settlement_once_per_reservation
  on private.usage_ledger (reservation_id) where entry_type = 'settlement';
create unique index correction_idempotency
  on private.usage_ledger (account_id, idempotency_key) where idempotency_key is not null;
create index usage_ledger_account_period_idx
  on private.usage_ledger (account_id, period_id, service);
create index usage_ledger_original_idx
  on private.usage_ledger (original_entry_id) where original_entry_id is not null;

create table private.usage_settlement_state (
  settlement_entry_id bigint primary key references private.usage_ledger(id),
  account_id uuid not null,
  period_id uuid not null,
  service text not null,
  unit text not null,
  settlement_allowance_quantity numeric(18,6) not null check (settlement_allowance_quantity >= 0),
  settlement_zen_quantity numeric(18,6) not null check (settlement_zen_quantity >= 0),
  settlement_zen_credits numeric(18,6) not null check (settlement_zen_credits >= 0),
  settlement_attributed_money_minor_units bigint not null check (settlement_attributed_money_minor_units >= 0),
  reversed_allowance_quantity numeric(18,6) not null default 0 check (reversed_allowance_quantity >= 0),
  reversed_zen_quantity numeric(18,6) not null default 0 check (reversed_zen_quantity >= 0),
  reversed_zen_credits numeric(18,6) not null default 0 check (reversed_zen_credits >= 0),
  reversed_attributed_money_minor_units bigint not null default 0 check (reversed_attributed_money_minor_units >= 0),
  aggregated_provider_cost_adjustment_usd numeric(18,8) not null default 0,
  constraint reversals_within_settlement check (
    reversed_allowance_quantity <= settlement_allowance_quantity
    and reversed_zen_quantity <= settlement_zen_quantity
    and reversed_zen_credits <= settlement_zen_credits
    and reversed_attributed_money_minor_units <= settlement_attributed_money_minor_units)
);

create table private.zen_ledger (
  id bigint generated always as identity primary key,
  account_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in
    ('topup', 'hold', 'settlement_deduction', 'release', 'reversal', 'adjustment')),
  delta_credits numeric(18,6) not null,
  balance_after_credits numeric(18,6) not null check (balance_after_credits >= 0),
  reserved_after_credits numeric(18,6) not null check (reserved_after_credits >= 0),
  payment_receipt_id bigint references private.payment_receipts(id),
  reservation_id bigint,
  ledger_entry_id bigint references private.usage_ledger(id),
  idempotency_key text,
  created_at timestamptz not null default now(),
  constraint zen_hold_release_zero_delta check (
    (entry_type in ('hold', 'release') and delta_credits = 0)
    or entry_type not in ('hold', 'release')),
  foreign key (account_id, reservation_id)
    references private.usage_reservations(account_id, id)
);
create unique index zen_ledger_correction_idempotency
  on private.zen_ledger (account_id, idempotency_key) where idempotency_key is not null;
create index zen_ledger_account_idx on private.zen_ledger (account_id, created_at);

create table private.project_usage_rollup (
  account_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  period_id uuid not null references private.billing_periods(id),
  service text not null references private.services(service),
  unit text not null,
  total_quantity numeric(18,6) not null default 0,
  total_zen_credits numeric(18,6) not null default 0,
  total_attributed_money_minor_units bigint not null default 0,
  total_provider_cost_usd numeric(18,8) not null default 0,
  primary key (account_id, project_id, period_id, service, unit)
);

alter table private.rate_limit_hits
  add column if not exists account_id uuid,
  add column if not exists service text;
update private.rate_limit_hits
   set account_id = user_id,
       service = case feature when 'cloud_ai' then 'transcription' else feature end
 where account_id is null;
alter table private.rate_limit_hits
  alter column user_id drop not null,
  alter column feature drop not null;
create index rate_limit_hits_account_service_idx
  on private.rate_limit_hits (account_id, service, hit_at);

create table private.outbox_events (
  id bigint generated always as identity primary key,
  event_id uuid unique not null default gen_random_uuid(),
  event_type text not null,
  aggregate_type text not null,
  aggregate_id text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts int not null default 0,
  available_at timestamptz not null default now(),
  delivered_at timestamptz,
  last_error text
);
create index outbox_pending_idx
  on private.outbox_events (available_at, id) where status in ('pending', 'failed');

create trigger usage_ledger_append_only
  before update or delete on private.usage_ledger
  for each row execute function private.forbid_ledger_mutation();
create trigger zen_ledger_append_only
  before update or delete on private.zen_ledger
  for each row execute function private.forbid_ledger_mutation();
create trigger payment_receipts_append_only
  before update or delete on private.payment_receipts
  for each row execute function private.forbid_ledger_mutation();
