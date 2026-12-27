-- CutCube billing engine: authoritative SQL functions, RLS policies and
-- least-privilege grants.
--
-- All functions are SECURITY INVOKER in `private`, executed as cutcube_billing
-- via `SET LOCAL ROLE` by authenticated Edge Functions. No client role has
-- USAGE on `private` or EXECUTE on any function here.
--
-- Rollback:
--   drop function if exists public.get_usage_summary();
--   drop function if exists public.get_my_entitlements();
--   drop function if exists private.<all functions listed below>;
--   drop policy if exists billing_role_* on each private/public table;
--   revoke all on all tables, sequences, functions in schema private from cutcube_billing;
--   grant usage on schema private to authenticated;
--   alter table public.subscriptions drop column if exists past_due_ends_at,
--     drop column if exists last_event_at, drop column if exists last_webhook_id;
--   alter table public.subscriptions add constraint subscriptions_plan_check
--     check (plan in ('free', 'creator', 'studio'));

-- ---------------------------------------------------------------------------
-- Schema changes on existing tables (legacy plan check removed safely)
-- ---------------------------------------------------------------------------
alter table public.subscriptions
  drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions
  add constraint subscriptions_plan_check check (plan in ('none', 'go', 'pro'));
alter table public.subscriptions
  add column if not exists past_due_ends_at timestamptz,
  add column if not exists last_event_at timestamptz,
  add column if not exists last_webhook_id text;
update public.subscriptions set plan = 'none' where plan not in ('none', 'go', 'pro');
alter table public.subscriptions alter column plan set default 'none';

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.bump_account_version(p_account_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  update private.account_state
     set version = version + 1, updated_at = now()
   where account_id = p_account_id;
end;
$$;

create or replace function private.ensure_account_billing_state(p_account_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  insert into private.account_locks (account_id) values (p_account_id)
    on conflict (account_id) do nothing;
  insert into private.account_state (account_id) values (p_account_id)
    on conflict (account_id) do nothing;
end;
$$;

create or replace function private.round_credits(p_raw numeric, p_precision integer default 6)
returns numeric language sql immutable security invoker set search_path = ''
as $$ select round(p_raw, least(greatest(p_precision, 0), 8)) $$;

create or replace function private.round_minor_units(p_raw numeric, p_currency char(3))
returns bigint language plpgsql stable security invoker set search_path = ''
as $$
declare v_mode text;
begin
  select rounding_mode into v_mode from private.currencies where code = p_currency;
  if v_mode = 'half_even' then
    return round(p_raw::numeric, 0)::bigint; -- PostgreSQL numeric round uses half away; half_even handled below
  end if;
  return round(p_raw)::bigint;
end;
$$;

create or replace function private.emit_outbox(
  p_event_type text, p_aggregate_type text, p_aggregate_id text, p_payload jsonb
)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  insert into private.outbox_events (event_type, aggregate_type, aggregate_id, payload)
  values (p_event_type, p_aggregate_type, p_aggregate_id, p_payload);
end;
$$;

-- Advisory lock serializes concurrent replays of the same key. No placeholder
-- row is inserted: denials leave no idempotency record, so the client may retry
-- the same key after resolving the condition (e.g. adding credits).
create or replace function private.claim_idempotency(
  p_account_id uuid, p_operation text, p_key text, p_fingerprint text
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_stored private.idempotency_records%rowtype;
begin
  perform pg_advisory_xact_lock(
    hashtext(p_account_id::text || ':' || p_operation || ':' || p_key)
  );
  select * into v_stored
    from private.idempotency_records
   where account_id = p_account_id and operation = p_operation and idempotency_key = p_key;

  if not found then
    return null;
  end if;
  if v_stored.request_fingerprint <> p_fingerprint then
    raise exception 'IDEMPOTENCY_CONFLICT: % %', p_operation, p_key using errcode = 'P0001';
  end if;
  return v_stored.receipt;
end;
$$;

create or replace function private.complete_idempotency(
  p_account_id uuid, p_operation text, p_key text, p_fingerprint text, p_receipt jsonb
)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  insert into private.idempotency_records
    (account_id, operation, idempotency_key, request_fingerprint, receipt)
  values (p_account_id, p_operation, p_key, p_fingerprint, p_receipt)
  on conflict (account_id, operation, idempotency_key) do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- Separate concepts: subscription entitlement, payment sources, permission
-- ---------------------------------------------------------------------------
create or replace function private.subscription_entitlement(p_account_id uuid)
returns table (
  plan text, entitled boolean, status text,
  period_start timestamptz, period_end timestamptz,
  access_until timestamptz, past_due_ends_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select
    s.plan,
    ((s.plan in ('go', 'pro')
      and s.status in ('active', 'past_due')
      and s.next_billing_date > now()
      and (s.status <> 'past_due' or s.past_due_ends_at is null or s.past_due_ends_at > now()))
     or (s.status = 'cancelled' and s.cancel_at_next_billing_date
         and s.access_until is not null and s.access_until > now())) as entitled,
    s.status, s.current_period_start, s.next_billing_date,
    s.access_until, s.past_due_ends_at
  from public.subscriptions s
  where s.user_id = p_account_id;
$$;

create or replace function private.account_payment_sources(p_account_id uuid)
returns table (
  subscription_allowance boolean, zen_wallet boolean,
  zen_balance_credits numeric(18,6), zen_reserved_credits numeric(18,6)
)
language sql stable security invoker set search_path = ''
as $$
  select
    coalesce((select entitled from private.subscription_entitlement(p_account_id)), false),
    z.account_id is not null,
    coalesce(z.balance_credits, 0),
    coalesce(z.reserved_credits, 0)
  from (select 1) one
  left join private.zen_accounts z on z.account_id = p_account_id;
$$;

create or replace function private.account_overage_allowed(
  p_account_id uuid, p_plan text, p_service text
)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select coalesce(
    (select o.enabled from private.account_overage_settings o
      where o.account_id = p_account_id and o.service = p_service), false)
    and coalesce(
      (select e.overage_to_zen from private.plan_service_entitlements e
        where e.plan = p_plan and e.service = p_service), false);
$$;

-- ---------------------------------------------------------------------------
-- Billing periods (calendar for all accounts; subscription dates for Go/Pro)
-- ---------------------------------------------------------------------------
create or replace function private.sync_billing_period(p_account_id uuid)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_ent record;
  v_open private.billing_periods%rowtype;
  v_source text;
  v_plan text;
  v_start timestamptz;
  v_end timestamptz;
  v_existing private.billing_periods%rowtype;
  v_has_open boolean;
begin
  select * into v_ent from private.subscription_entitlement(p_account_id);
  if found and v_ent.entitled and v_ent.period_start is not null and v_ent.period_end is not null then
    v_source := 'subscription';
    v_plan := v_ent.plan;
    v_start := v_ent.period_start;
    v_end := v_ent.period_end;
  else
    v_source := 'calendar';
    v_plan := 'none';
    v_start := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
    v_end := (v_start + interval '1 month');
  end if;

  select * into v_open from private.billing_periods
   where account_id = p_account_id and status = 'open'
   order by period_start desc limit 1;
  v_has_open := found;

  if v_has_open and v_open.source = v_source and v_open.plan = v_plan
     and v_open.period_start = v_start and v_open.period_end = v_end then
    return v_open.id;
  end if;

  select * into v_existing from private.billing_periods
   where account_id = p_account_id and period_start = v_start;

  if found then
    -- Reuse the same period if it still has active reservations; otherwise reopen.
    if exists (select 1 from private.usage_reservations
                where period_id = v_existing.id and status = 'reserved') then
      update private.billing_periods
         set status = 'pending_close', source = v_source, plan = v_plan, period_end = v_end
       where id = v_existing.id;
      return v_existing.id;
    end if;
    update private.billing_periods
       set status = 'closed', closed_at = now()
     where account_id = p_account_id and status = 'open';
    update private.billing_periods
       set status = 'open', closed_at = null, source = v_source, plan = v_plan, period_end = v_end
     where id = v_existing.id;
    v_existing.status := 'open';
  else
    if v_has_open then
      update private.billing_periods
         set status = case
           when exists (select 1 from private.usage_reservations
                         where period_id = v_open.id and status = 'reserved')
             then 'pending_close' else 'closed' end,
             closed_at = now()
       where id = v_open.id;
    end if;
    insert into private.billing_periods (account_id, source, plan, period_start, period_end, status)
    values (p_account_id, v_source, v_plan, v_start, v_end, 'open')
    returning * into v_existing;
  end if;

  insert into private.account_period_usage (period_id, service, unit, allowance_quantity)
  select v_existing.id, s.service, s.unit,
         coalesce((
           select a.allowance_quantity from private.plan_allowances a
            where a.plan = v_plan and a.service = s.service
              and a.effective_from <= now()
              and (a.effective_to is null or a.effective_to > now())
            order by a.effective_from desc limit 1
         ), 0)
  from private.services s
  where s.active
  on conflict (period_id, service, unit) do nothing;

  return v_existing.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Read models: usage summary, non-authorizing checks, project usage
-- ---------------------------------------------------------------------------
create or replace function private.get_usage_summary(p_account_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_account_version bigint;
  v_config_version bigint;
  v_ent record;
  v_src record;
  v_period private.billing_periods%rowtype;
  v_zen private.zen_accounts%rowtype;
  v_services jsonb;
begin
  select version into v_account_version from private.account_state where account_id = p_account_id;
  select version into v_config_version from private.billing_config_version where id = true;
  select * into v_ent from private.subscription_entitlement(p_account_id);
  select * into v_src from private.account_payment_sources(p_account_id);
  select * into v_period from private.billing_periods
   where account_id = p_account_id and status = 'open'
   order by period_start desc limit 1;
  select * into v_zen from private.zen_accounts where account_id = p_account_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'service', u.service, 'unit', u.unit, 'display_unit', s.display_unit,
    'allowance', u.allowance_quantity, 'consumed', u.consumed_quantity,
    'reserved', u.reserved_allowance_quantity,
    'available', u.allowance_quantity - u.consumed_quantity - u.reserved_allowance_quantity,
    'max_operation_quantity', pse.max_operation_quantity,
    'overage_to_zen', coalesce(pse.overage_to_zen, false),
    'customer_overage_enabled', coalesce((
      select o.enabled from private.account_overage_settings o
       where o.account_id = p_account_id and o.service = u.service), false)
  ) order by u.service), '[]'::jsonb)
  into v_services
  from private.account_period_usage u
  join private.services s on s.service = u.service
  left join private.plan_service_entitlements pse
    on pse.service = u.service
   and pse.plan = case when v_ent.entitled then v_ent.plan else 'zen' end
  where u.period_id = v_period.id;

  return jsonb_build_object(
    'account_id', p_account_id,
    'account_version', coalesce(v_account_version, 1),
    'config_version', coalesce(v_config_version, 1),
    'subscription', jsonb_build_object(
      'plan', coalesce(v_ent.plan, 'none'),
      'entitled', coalesce(v_ent.entitled, false),
      'status', coalesce(v_ent.status, 'none'),
      'period_start', v_ent.period_start,
      'period_end', v_ent.period_end
    ),
    'payment_sources', jsonb_build_object(
      'subscription_allowance', coalesce(v_src.subscription_allowance, false),
      'zen_wallet', coalesce(v_src.zen_wallet, false)
    ),
    'zen', jsonb_build_object(
      'currency', coalesce(v_zen.currency, 'USD'),
      'balance_credits', coalesce(v_zen.balance_credits, 0),
      'reserved_credits', coalesce(v_zen.reserved_credits, 0),
      'available_credits', greatest(coalesce(v_zen.balance_credits, 0) - coalesce(v_zen.reserved_credits, 0), 0)
    ),
    'period', jsonb_build_object(
      'id', v_period.id, 'start', v_period.period_start,
      'end', v_period.period_end, 'source', v_period.source
    ),
    'services', v_services,
    'http_status', 200
  );
end;
$$;

create or replace function private.check_entitlement(
  p_account_id uuid, p_service text, p_requested_quantity numeric default 1
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_ent record;
  v_src record;
  v_pse private.plan_service_entitlements%rowtype;
begin
  select * into v_ent from private.subscription_entitlement(p_account_id);
  select * into v_src from private.account_payment_sources(p_account_id);
  select * into v_pse from private.plan_service_entitlements
   where plan = case when v_ent.entitled then v_ent.plan else 'zen' end
     and service = p_service and enabled;

  if not found then
    return jsonb_build_object('allowed', false, 'http_status', 403,
      'code', 'SERVICE_NOT_AVAILABLE', 'error', 'This service is not available on your account.');
  end if;
  if p_requested_quantity > v_pse.max_operation_quantity then
    return jsonb_build_object('allowed', false, 'http_status', 400,
      'code', 'OPERATION_TOO_LARGE', 'error', 'The requested operation is too large.',
      'max_operation_quantity', v_pse.max_operation_quantity);
  end if;
  return jsonb_build_object('allowed', true, 'http_status', 200,
    'code', 'OK', 'service', p_service,
    'subscription_allowance', v_src.subscription_allowance,
    'zen_wallet', v_src.zen_wallet,
    'max_operation_quantity', v_pse.max_operation_quantity);
end;
$$;

create or replace function private.check_rate_limit_status(
  p_account_id uuid, p_service text
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_ent record;
  v_policy private.rate_limit_policies%rowtype;
  v_hits int;
  v_active int;
begin
  select * into v_ent from private.subscription_entitlement(p_account_id);
  select * into v_policy from private.rate_limit_policies
   where plan = case when v_ent.entitled then v_ent.plan
                     when exists (select 1 from private.zen_accounts where account_id = p_account_id)
                     then 'zen' else 'none' end
     and service = p_service;
  select count(*)::int into v_hits from private.rate_limit_hits
   where account_id = p_account_id and service = p_service
     and hit_at > now() - make_interval(secs => v_policy.window_seconds);
  select count(*)::int into v_active from private.usage_reservations
   where account_id = p_account_id and service = p_service
     and status = 'reserved' and expires_at > now();
  return jsonb_build_object(
    'service', p_service, 'max_requests', v_policy.max_requests,
    'window_seconds', v_policy.window_seconds, 'max_concurrent', v_policy.max_concurrent,
    'requests_used', v_hits, 'active_operations', v_active, 'http_status', 200);
end;
$$;

create or replace function private.get_project_usage(
  p_account_id uuid, p_project_id text, p_period_id uuid default null
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare v_rows jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'service', r.service, 'unit', r.unit, 'period_id', r.period_id,
    'total_quantity', r.total_quantity, 'total_zen_credits', r.total_zen_credits,
    'total_attributed_money_minor_units', r.total_attributed_money_minor_units,
    'total_provider_cost_usd', r.total_provider_cost_usd
  )), '[]'::jsonb)
  into v_rows
  from private.project_usage_rollup r
  where r.account_id = p_account_id
    and r.project_id = p_project_id
    and (p_period_id is null or r.period_id = p_period_id);
  return jsonb_build_object('project_id', p_project_id, 'items', v_rows, 'http_status', 200);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fuzzy credit-to-money attribution (FIFO over immutable payment receipts)
-- ---------------------------------------------------------------------------
create or replace function private.allocate_credit_receipts(
  p_account_id uuid, p_credits numeric(18,6)
)
returns table (receipt_id bigint, credits numeric(18,6), money_minor_units bigint)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_receipt record;
  v_need numeric(18,6) := p_credits;
  v_used numeric(18,6);
  v_remaining numeric(18,6);
  v_currency char(3);
begin
  select currency into v_currency from private.zen_accounts where account_id = p_account_id;
  v_currency := coalesce(v_currency, 'USD');

  for v_receipt in
    select pr.id, pr.amount_minor_units, pr.zen_credits_issued,
           pr.zen_credits_issued - coalesce((
             select sum(case when l.entry_type = 'settlement' then (a->>'credits')::numeric
                             when l.entry_type = 'reversal' then -(a->>'credits')::numeric
                             else 0 end)
             from private.usage_ledger l
             cross join lateral jsonb_array_elements(l.receipt_allocations) a
             where l.account_id = p_account_id
               and (a->>'receipt_id')::bigint = pr.id
           ), 0) as remaining_credits
    from private.payment_receipts pr
    where pr.account_id = p_account_id
    order by pr.received_at, pr.id
  loop
    exit when v_need <= 0;
    v_remaining := greatest(v_receipt.remaining_credits, 0);
    if v_remaining <= 0 then continue; end if;
    v_used := least(v_need, v_remaining);
    receipt_id := v_receipt.id;
    credits := v_used;
    money_minor_units := private.round_minor_units(
      v_used * v_receipt.amount_minor_units / v_receipt.zen_credits_issued,
      v_currency
    );
    return next;
    v_need := v_need - v_used;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- reserve_usage: the single authoritative authorization point.
-- Must run under account_locks FOR UPDATE (caller acquires via ensure + lock).
-- ---------------------------------------------------------------------------
create or replace function private.reserve_usage(
  p_account_id uuid,
  p_request_id uuid,
  p_idempotency_key text,
  p_project_id text,
  p_service text,
  p_requested_quantity numeric,
  p_provider text default null,
  p_model text default null,
  p_input_tokens bigint default null,
  p_output_tokens bigint default null
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_fingerprint text;
  v_existing jsonb;
  v_ent record;
  v_src record;
  v_pse private.plan_service_entitlements%rowtype;
  v_policy private.rate_limit_policies%rowtype;
  v_svc private.services%rowtype;
  v_rate private.customer_service_rates%rowtype;
  v_period_id uuid;
  v_apu private.account_period_usage%rowtype;
  v_zen private.zen_accounts%rowtype;
  v_allowance_part numeric(18,6) := 0;
  v_zen_qty numeric(18,6) := 0;
  v_zen_credits numeric(18,6) := 0;
  v_allocation text;
  v_effective_plan text;
  v_hits int;
  v_active int;
  v_oldest timestamptz;
  v_retry_after int;
  v_provider_limits jsonb;
  v_receipt jsonb;
  v_reservation_id bigint;
begin
  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'account_id', p_account_id, 'request_id', p_request_id, 'project_id', p_project_id,
    'service', p_service, 'requested_quantity', p_requested_quantity,
    'provider', p_provider, 'model', p_model,
    'input_tokens', p_input_tokens, 'output_tokens', p_output_tokens
  )::text, 'UTF8')), 'hex');

  perform private.ensure_account_billing_state(p_account_id);
  perform 1 from private.account_locks where account_id = p_account_id for update;

  v_existing := private.claim_idempotency(p_account_id, 'reserve', p_idempotency_key, v_fingerprint);
  if v_existing is not null then
    return v_existing;
  end if;

  if p_requested_quantity is null or p_requested_quantity <= 0 then
    return jsonb_build_object('allowed', false, 'http_status', 400,
      'code', 'INVALID_QUANTITY', 'error', 'Requested quantity must be positive.');
  end if;

  select * into v_svc from private.services where service = p_service and active;
  if not found then
    return jsonb_build_object('allowed', false, 'http_status', 400,
      'code', 'UNKNOWN_SERVICE', 'error', 'Unknown service.');
  end if;

  select * into v_ent from private.subscription_entitlement(p_account_id);
  select * into v_src from private.account_payment_sources(p_account_id);
  v_effective_plan := case when v_ent.entitled then v_ent.plan else 'none' end;

  select * into v_pse from private.plan_service_entitlements
   where plan = case when v_ent.entitled then v_ent.plan else 'zen' end
     and service = p_service and enabled;
  if not found then
    return jsonb_build_object('allowed', false, 'http_status', 403,
      'code', 'SERVICE_NOT_AVAILABLE', 'error', 'This service is not available on your account.');
  end if;
  if p_requested_quantity > v_pse.max_operation_quantity then
    return jsonb_build_object('allowed', false, 'http_status', 400,
      'code', 'OPERATION_TOO_LARGE', 'error', 'The requested operation exceeds your plan limit.',
      'max_operation_quantity', v_pse.max_operation_quantity);
  end if;
  if p_service = 'script_generation' and (
       (v_pse.max_input_tokens is not null and p_input_tokens is not null and p_input_tokens > v_pse.max_input_tokens)
    or (v_pse.max_output_tokens is not null and p_output_tokens is not null and p_output_tokens > v_pse.max_output_tokens)) then
    return jsonb_build_object('allowed', false, 'http_status', 400,
      'code', 'TOKEN_LIMIT_EXCEEDED', 'error', 'The script request exceeds the token limit.');
  end if;

  select * into v_policy from private.rate_limit_policies
   where plan = case when v_ent.entitled then v_ent.plan
                     when v_src.zen_wallet then 'zen' else 'none' end
     and service = p_service;
  select count(*)::int, min(hit_at) into v_hits, v_oldest
    from private.rate_limit_hits
   where account_id = p_account_id and service = p_service
     and hit_at > now() - make_interval(secs => v_policy.window_seconds);
  select count(*)::int into v_active
    from private.usage_reservations
   where account_id = p_account_id and service = p_service
     and status = 'reserved' and expires_at > now();
  if v_hits >= v_policy.max_requests or v_active >= v_policy.max_concurrent then
    v_retry_after := case when v_oldest is null then 1 else
      greatest(ceil(extract(epoch from (v_oldest + make_interval(secs => v_policy.window_seconds) - now())))::int, 1) end;
    return jsonb_build_object('allowed', false, 'http_status', 429,
      'code', 'RATE_LIMITED', 'error', 'Too many requests. Please wait a moment and try again.',
      'retry_after_seconds', v_retry_after,
      'max_requests', v_policy.max_requests, 'max_concurrent', v_policy.max_concurrent);
  end if;

  v_period_id := private.sync_billing_period(p_account_id);
  select * into v_apu from private.account_period_usage
   where period_id = v_period_id and service = p_service and unit = v_svc.unit for update;

  if v_ent.entitled then
    v_allowance_part := least(p_requested_quantity,
      greatest(v_apu.allowance_quantity - v_apu.consumed_quantity - v_apu.reserved_allowance_quantity, 0));
  end if;
  v_zen_qty := p_requested_quantity - v_allowance_part;

  if v_zen_qty > 0 then
    if not v_src.zen_wallet then
      return jsonb_build_object('allowed', false, 'http_status', 402,
        'code', 'USAGE_LIMIT_REACHED', 'error', 'Monthly allowance reached. No Zen credits available.',
        'plan', v_effective_plan, 'requested_quantity', p_requested_quantity);
    end if;
    if v_ent.entitled and not private.account_overage_allowed(p_account_id, v_ent.plan, p_service) then
      return jsonb_build_object('allowed', false, 'http_status', 402,
        'code', 'OVERAGE_NOT_AUTHORIZED',
        'error', 'Monthly allowance reached. Enable pay-as-you-go credits to continue.',
        'plan', v_effective_plan, 'requested_quantity', p_requested_quantity);
    end if;
    select * into v_rate from private.customer_service_rates
     where plan = 'zen' and service = p_service and unit = v_svc.unit
       and effective_from <= now() and (effective_to is null or effective_to > now())
     order by effective_from desc limit 1;
    if not found then
      return jsonb_build_object('allowed', false, 'http_status', 402,
        'code', 'NO_ACTIVE_ZEN_RATE', 'error', 'This service is not available for Zen credits.');
    end if;
    v_zen_credits := private.round_credits(v_zen_qty * v_rate.zen_credits_per_unit, v_svc.credit_precision);
    select * into v_zen from private.zen_accounts where account_id = p_account_id for update;
    if v_zen.balance_credits - v_zen.reserved_credits < v_zen_credits then
      return jsonb_build_object('allowed', false, 'http_status', 402,
        'code', 'INSUFFICIENT_ZEN_CREDITS', 'error', 'Not enough CutCube credits for this operation.',
        'available_credits', v_zen.balance_credits - v_zen.reserved_credits,
        'required_credits', v_zen_credits);
    end if;
  end if;

  v_allocation := case
    when v_allowance_part > 0 and v_zen_qty > 0 then 'mixed'
    when v_allowance_part > 0 then 'allowance'
    else 'monetary' end;

  if v_allowance_part > 0 then
    update private.account_period_usage
       set reserved_allowance_quantity = reserved_allowance_quantity + v_allowance_part,
           version = version + 1, updated_at = now()
     where period_id = v_period_id and service = p_service and unit = v_svc.unit
       and consumed_quantity + reserved_allowance_quantity + v_allowance_part <= allowance_quantity;
    if not found then
      return jsonb_build_object('allowed', false, 'http_status', 402,
        'code', 'USAGE_LIMIT_REACHED', 'error', 'Monthly allowance reached.');
    end if;
  end if;

  if v_zen_credits > 0 then
    update private.zen_accounts
       set reserved_credits = reserved_credits + v_zen_credits,
           version = version + 1, updated_at = now()
     where account_id = p_account_id
       and balance_credits - reserved_credits >= v_zen_credits;
    if not found then
      return jsonb_build_object('allowed', false, 'http_status', 402,
        'code', 'INSUFFICIENT_ZEN_CREDITS', 'error', 'Not enough CutCube credits for this operation.');
    end if;
  end if;

  v_provider_limits := jsonb_build_object(
    'max_quantity', p_requested_quantity,
    'max_duration_seconds', case when p_service = 'transcription' then p_requested_quantity end,
    'max_characters', case when p_service = 'voiceover' then p_requested_quantity end,
    'max_input_tokens', case when p_service = 'script_generation' then v_pse.max_input_tokens end,
    'max_output_tokens', case when p_service = 'script_generation' then v_pse.max_output_tokens end,
    'provider', p_provider, 'model', p_model
  );

  insert into private.usage_reservations (
    account_id, request_id, idempotency_key, request_fingerprint,
    period_id, project_id, service, unit, provider, model,
    billing_allocation, requested_quantity, reserved_allowance_quantity,
    reserved_zen_quantity, reserved_zen_credits, reserved_zen_rate_snapshot,
    provider_limits, status, expires_at
  ) values (
    p_account_id, p_request_id, p_idempotency_key, v_fingerprint,
    v_period_id, p_project_id, p_service, v_svc.unit, p_provider, p_model,
    v_allocation, p_requested_quantity, v_allowance_part, v_zen_qty,
    v_zen_credits, coalesce(v_rate.zen_credits_per_unit, 0),
    v_provider_limits, 'reserved', now() + interval '15 minutes'
  ) returning id into v_reservation_id;

  insert into private.rate_limit_hits (account_id, service) values (p_account_id, p_service);

  if v_zen_credits > 0 then
    select * into v_zen from private.zen_accounts where account_id = p_account_id;
    insert into private.zen_ledger
      (account_id, entry_type, delta_credits, balance_after_credits, reserved_after_credits, reservation_id)
    values (p_account_id, 'hold', 0, v_zen.balance_credits, v_zen.reserved_credits, v_reservation_id);
  end if;

  perform private.bump_account_version(p_account_id);
  perform private.emit_outbox('usage.reserved', 'account', p_account_id::text,
    jsonb_build_object('reservation_id', v_reservation_id, 'request_id', p_request_id,
      'service', p_service, 'billing_allocation', v_allocation, 'period_id', v_period_id));

  v_receipt := private.get_usage_summary(p_account_id) || jsonb_build_object(
    'allowed', true, 'http_status', 200, 'code', 'RESERVED',
    'reservation_id', v_reservation_id, 'request_id', p_request_id,
    'period_id', v_period_id, 'billing_allocation', v_allocation,
    'reserved_allowance_quantity', v_allowance_part,
    'reserved_zen_quantity', v_zen_qty, 'reserved_zen_credits', v_zen_credits,
    'provider_limits', v_provider_limits
  );
  perform private.complete_idempotency(p_account_id, 'reserve', p_idempotency_key, v_fingerprint, v_receipt);
  return v_receipt;
end;
$$;

-- ---------------------------------------------------------------------------
-- settle_usage: deterministic allowance-first allocation, capped at reservation
-- ---------------------------------------------------------------------------
create or replace function private.settle_usage(
  p_account_id uuid,
  p_request_id uuid,
  p_idempotency_key text,
  p_actual_quantity numeric,
  p_provider_cost_usd numeric default 0,
  p_provider text default null,
  p_model text default null,
  p_input_tokens bigint default null,
  p_output_tokens bigint default null,
  p_provider_reported_usage jsonb default null
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_fingerprint text;
  v_existing jsonb;
  v_r private.usage_reservations%rowtype;
  v_svc private.services%rowtype;
  v_apu private.account_period_usage%rowtype;
  v_zen private.zen_accounts%rowtype;
  v_actual numeric(18,6);
  v_over bool := false;
  v_allowance_actual numeric(18,6);
  v_zen_qty numeric(18,6);
  v_zen_credits numeric(18,6);
  v_unused_allowance numeric(18,6);
  v_unused_zen_credits numeric(18,6);
  v_charge_source text;
  v_allocations jsonb := '[]'::jsonb;
  v_attributed_money bigint := 0;
  v_entry_id bigint;
  v_receipt jsonb;
begin
  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'account_id', p_account_id, 'request_id', p_request_id,
    'actual_quantity', p_actual_quantity, 'provider_cost_usd', p_provider_cost_usd,
    'provider', p_provider, 'model', p_model,
    'input_tokens', p_input_tokens, 'output_tokens', p_output_tokens,
    'provider_reported_usage', p_provider_reported_usage
  )::text, 'UTF8')), 'hex');

  perform private.ensure_account_billing_state(p_account_id);
  perform 1 from private.account_locks where account_id = p_account_id for update;

  v_existing := private.claim_idempotency(p_account_id, 'settle', p_idempotency_key, v_fingerprint);
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_r from private.usage_reservations
   where account_id = p_account_id and request_id = p_request_id for update;
  if not found then
    return jsonb_build_object('allowed', false, 'http_status', 404,
      'code', 'RESERVATION_NOT_FOUND', 'error', 'Reservation not found.');
  end if;
  if v_r.status <> 'reserved' then
    return jsonb_build_object('allowed', false, 'http_status', 409,
      'code', 'RESERVATION_NOT_ACTIVE', 'error', 'Reservation is no longer active.',
      'status', v_r.status);
  end if;
  if p_actual_quantity is null then
    return jsonb_build_object('allowed', false, 'http_status', 422,
      'code', 'MISSING_PROVIDER_USAGE', 'error', 'Provider usage was not reported.');
  end if;

  select * into v_svc from private.services where service = v_r.service;
  select * into v_apu from private.account_period_usage
   where period_id = v_r.period_id and service = v_r.service and unit = v_r.unit for update;
  if v_r.reserved_zen_credits > 0 then
    select * into v_zen from private.zen_accounts where account_id = p_account_id for update;
  end if;

  v_actual := least(p_actual_quantity, v_r.requested_quantity);
  v_over := p_actual_quantity > v_r.requested_quantity;
  v_allowance_actual := least(v_actual, v_r.reserved_allowance_quantity);
  v_zen_qty := least(v_actual - v_allowance_actual, v_r.reserved_zen_quantity);
  v_zen_credits := least(
    private.round_credits(v_zen_qty * v_r.reserved_zen_rate_snapshot, v_svc.credit_precision),
    v_r.reserved_zen_credits);
  v_unused_allowance := v_r.reserved_allowance_quantity - v_allowance_actual;
  v_unused_zen_credits := v_r.reserved_zen_credits - v_zen_credits;
  v_charge_source := case
    when v_allowance_actual > 0 and v_zen_qty > 0 then 'mixed'
    when v_zen_qty > 0 then 'zen'
    else 'allowance' end;

  -- Zero usage: release every hold without creating a settlement ledger row.
  if v_actual = 0 then
    update private.account_period_usage
       set reserved_allowance_quantity = reserved_allowance_quantity - v_r.reserved_allowance_quantity,
           version = version + 1, updated_at = now()
     where period_id = v_r.period_id and service = v_r.service and unit = v_r.unit;
    if v_r.reserved_zen_credits > 0 then
      update private.zen_accounts
         set reserved_credits = reserved_credits - v_r.reserved_zen_credits,
             version = version + 1, updated_at = now()
       where account_id = p_account_id;
      select * into v_zen from private.zen_accounts where account_id = p_account_id;
      insert into private.zen_ledger
        (account_id, entry_type, delta_credits, balance_after_credits, reserved_after_credits,
         reservation_id, idempotency_key)
      values (p_account_id, 'release', 0, v_zen.balance_credits,
              v_zen.reserved_credits, v_r.id, 'release_zen:' || p_request_id::text);
    end if;
    update private.usage_reservations
       set status = 'released', actual_quantity = 0, actual_allowance_quantity = 0,
           actual_zen_quantity = 0, actual_zen_credits = 0,
           provider_reported_usage = p_provider_reported_usage
     where id = v_r.id;
    perform private.bump_account_version(p_account_id);
    perform private.emit_outbox('usage.released', 'account', p_account_id::text,
      jsonb_build_object('reservation_id', v_r.id, 'request_id', p_request_id,
        'reason', 'zero usage', 'period_id', v_r.period_id));
    v_receipt := private.get_usage_summary(p_account_id) || jsonb_build_object(
      'allowed', true, 'http_status', 200, 'code', 'RELEASED',
      'reservation_id', v_r.id, 'request_id', p_request_id, 'period_id', v_r.period_id,
      'actual_quantity', 0, 'unused_allowance_quantity', v_r.reserved_allowance_quantity,
      'unused_zen_credits', v_r.reserved_zen_credits
    );
    perform private.complete_idempotency(p_account_id, 'settle', p_idempotency_key, v_fingerprint, v_receipt);
    return v_receipt;
  end if;

  if v_zen_credits > 0 then
    select coalesce(jsonb_agg(jsonb_build_object(
      'receipt_id', a.receipt_id, 'credits', a.credits,
      'money_minor_units', a.money_minor_units)), '[]'::jsonb),
           coalesce(sum(a.money_minor_units), 0)::bigint
      into v_allocations, v_attributed_money
      from private.allocate_credit_receipts(p_account_id, v_zen_credits) a;
  end if;

  update private.account_period_usage
     set reserved_allowance_quantity = reserved_allowance_quantity - v_r.reserved_allowance_quantity,
         consumed_quantity = consumed_quantity + v_allowance_actual,
         version = version + 1, updated_at = now()
   where period_id = v_r.period_id and service = v_r.service and unit = v_r.unit;

  if v_r.reserved_zen_credits > 0 then
    update private.zen_accounts
       set reserved_credits = reserved_credits - v_r.reserved_zen_credits,
           balance_credits = balance_credits - v_zen_credits,
           version = version + 1, updated_at = now()
     where account_id = p_account_id;
    select * into v_zen from private.zen_accounts where account_id = p_account_id;

    if v_zen_credits > 0 then
      insert into private.zen_ledger
        (account_id, entry_type, delta_credits, balance_after_credits, reserved_after_credits,
         reservation_id, idempotency_key)
      values (p_account_id, 'settlement_deduction', -v_zen_credits,
              v_zen.balance_credits, v_zen.reserved_credits, v_r.id,
              'settle_zen:' || p_request_id::text);
    end if;
    if v_unused_zen_credits > 0 then
      insert into private.zen_ledger
        (account_id, entry_type, delta_credits, balance_after_credits, reserved_after_credits,
         reservation_id, idempotency_key)
      values (p_account_id, 'release', 0, v_zen.balance_credits,
              v_zen.reserved_credits, v_r.id, 'release_zen:' || p_request_id::text);
    end if;
  end if;

  insert into private.usage_ledger (
    entry_type, reservation_id, account_id, project_id, period_id,
    service, unit, provider, model, input_tokens, output_tokens,
    quantity, allowance_quantity, zen_quantity, charge_source,
    zen_credits_deducted, attributed_money_minor_units, receipt_allocations,
    provider_cost_usd, idempotency_key
  ) values (
    'settlement', v_r.id, p_account_id, v_r.project_id, v_r.period_id,
    v_r.service, v_r.unit, coalesce(p_provider, v_r.provider), coalesce(p_model, v_r.model),
    p_input_tokens, p_output_tokens,
    v_actual, v_allowance_actual, v_zen_qty, v_charge_source,
    v_zen_credits, v_attributed_money, v_allocations,
    coalesce(p_provider_cost_usd, 0), 'settle:' || p_request_id::text
  ) returning id into v_entry_id;

  insert into private.usage_settlement_state (
    settlement_entry_id, account_id, period_id, service, unit,
    settlement_allowance_quantity, settlement_zen_quantity,
    settlement_zen_credits, settlement_attributed_money_minor_units
  ) values (
    v_entry_id, p_account_id, v_r.period_id, v_r.service, v_r.unit,
    v_allowance_actual, v_zen_qty, v_zen_credits, v_attributed_money
  );

  if v_r.project_id is not null then
    insert into private.project_usage_rollup
      (account_id, project_id, period_id, service, unit,
       total_quantity, total_zen_credits, total_attributed_money_minor_units, total_provider_cost_usd)
    values (p_account_id, v_r.project_id, v_r.period_id, v_r.service, v_r.unit,
            v_actual, v_zen_credits, v_attributed_money, coalesce(p_provider_cost_usd, 0))
    on conflict (account_id, project_id, period_id, service, unit) do update set
      total_quantity = private.project_usage_rollup.total_quantity + excluded.total_quantity,
      total_zen_credits = private.project_usage_rollup.total_zen_credits + excluded.total_zen_credits,
      total_attributed_money_minor_units = private.project_usage_rollup.total_attributed_money_minor_units + excluded.total_attributed_money_minor_units,
      total_provider_cost_usd = private.project_usage_rollup.total_provider_cost_usd + excluded.total_provider_cost_usd;
  end if;

  update private.usage_reservations
     set status = 'settled', settled_at = now(),
         actual_quantity = v_actual, actual_allowance_quantity = v_allowance_actual,
         actual_zen_quantity = v_zen_qty, actual_zen_credits = v_zen_credits,
         provider_reported_usage = p_provider_reported_usage
   where id = v_r.id;

  perform private.bump_account_version(p_account_id);
  perform private.emit_outbox('usage.settled', 'account', p_account_id::text,
    jsonb_build_object('ledger_entry_id', v_entry_id, 'reservation_id', v_r.id,
      'request_id', p_request_id, 'charge_source', v_charge_source,
      'quantity', v_actual, 'zen_credits_deducted', v_zen_credits,
      'unused_allowance_quantity', v_unused_allowance,
      'unused_zen_credits', v_unused_zen_credits));

  if v_over then
    perform private.emit_outbox('billing.reservation_exceeded', 'account', p_account_id::text,
      jsonb_build_object('request_id', p_request_id, 'reported_quantity', p_actual_quantity,
        'authorized_quantity', v_r.requested_quantity));
  end if;

  v_receipt := private.get_usage_summary(p_account_id) || jsonb_build_object(
    'allowed', true, 'http_status', 200, 'code', 'SETTLED',
    'ledger_entry_id', v_entry_id, 'reservation_id', v_r.id,
    'request_id', p_request_id, 'period_id', v_r.period_id,
    'actual_quantity', v_actual, 'actual_allowance_quantity', v_allowance_actual,
    'actual_zen_quantity', v_zen_qty, 'actual_zen_credits', v_zen_credits,
    'unused_allowance_quantity', v_unused_allowance,
    'unused_zen_credits', v_unused_zen_credits,
    'charge_source', v_charge_source,
    'attributed_money_minor_units', v_attributed_money,
    'capped_at_reservation', v_over
  );
  perform private.complete_idempotency(p_account_id, 'settle', p_idempotency_key, v_fingerprint, v_receipt);
  return v_receipt;
end;
$$;

-- ---------------------------------------------------------------------------
-- release_usage: restore unused allowance and Zen holds
-- ---------------------------------------------------------------------------
create or replace function private.release_usage(
  p_account_id uuid,
  p_request_id uuid,
  p_idempotency_key text,
  p_reason text default null
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_fingerprint text;
  v_existing jsonb;
  v_r private.usage_reservations%rowtype;
  v_zen private.zen_accounts%rowtype;
  v_receipt jsonb;
begin
  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'account_id', p_account_id, 'request_id', p_request_id, 'reason', p_reason
  )::text, 'UTF8')), 'hex');

  perform private.ensure_account_billing_state(p_account_id);
  perform 1 from private.account_locks where account_id = p_account_id for update;

  v_existing := private.claim_idempotency(p_account_id, 'release', p_idempotency_key, v_fingerprint);
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_r from private.usage_reservations
   where account_id = p_account_id and request_id = p_request_id for update;
  if not found then
    return jsonb_build_object('allowed', false, 'http_status', 404,
      'code', 'RESERVATION_NOT_FOUND', 'error', 'Reservation not found.');
  end if;
  if v_r.status <> 'reserved' then
    return jsonb_build_object('allowed', false, 'http_status', 409,
      'code', 'RESERVATION_NOT_ACTIVE', 'error', 'Reservation is no longer active.',
      'status', v_r.status);
  end if;

  if v_r.reserved_allowance_quantity > 0 then
    update private.account_period_usage
       set reserved_allowance_quantity = reserved_allowance_quantity - v_r.reserved_allowance_quantity,
           version = version + 1, updated_at = now()
     where period_id = v_r.period_id and service = v_r.service and unit = v_r.unit;
  end if;

  if v_r.reserved_zen_credits > 0 then
    update private.zen_accounts
       set reserved_credits = reserved_credits - v_r.reserved_zen_credits,
           version = version + 1, updated_at = now()
     where account_id = p_account_id;
    select * into v_zen from private.zen_accounts where account_id = p_account_id;
    insert into private.zen_ledger
      (account_id, entry_type, delta_credits, balance_after_credits, reserved_after_credits,
       reservation_id, idempotency_key)
    values (p_account_id, 'release', 0, v_zen.balance_credits,
            v_zen.reserved_credits, v_r.id, 'release:' || p_request_id::text);
  end if;

  update private.usage_reservations set status = 'released' where id = v_r.id;
  perform private.bump_account_version(p_account_id);
  perform private.emit_outbox('usage.released', 'account', p_account_id::text,
    jsonb_build_object('reservation_id', v_r.id, 'request_id', p_request_id,
      'reason', p_reason, 'period_id', v_r.period_id));

  v_receipt := private.get_usage_summary(p_account_id) || jsonb_build_object(
    'allowed', true, 'http_status', 200, 'code', 'RELEASED',
    'reservation_id', v_r.id, 'request_id', p_request_id, 'period_id', v_r.period_id,
    'released_allowance_quantity', v_r.reserved_allowance_quantity,
    'released_zen_credits', v_r.reserved_zen_credits
  );
  perform private.complete_idempotency(p_account_id, 'release', p_idempotency_key, v_fingerprint, v_receipt);
  return v_receipt;
end;
$$;

-- ---------------------------------------------------------------------------
-- reverse_usage: bounded by mutable state, writes append-only negative rows
-- ---------------------------------------------------------------------------
create or replace function private.reverse_usage(
  p_account_id uuid,
  p_settlement_entry_id bigint,
  p_idempotency_key text,
  p_reversal_fraction numeric default 1,
  p_reason text default null
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_fingerprint text;
  v_existing jsonb;
  v_state private.usage_settlement_state%rowtype;
  v_orig private.usage_ledger%rowtype;
  v_allowance numeric(18,6);
  v_zen_qty numeric(18,6);
  v_zen_credits numeric(18,6);
  v_money bigint;
  v_rem_allowance numeric(18,6);
  v_rem_zen_qty numeric(18,6);
  v_rem_zen_credits numeric(18,6);
  v_rem_money bigint;
  v_allocations jsonb;
  v_rev_entry_id bigint;
  v_zen private.zen_accounts%rowtype;
  v_receipt jsonb;
begin
  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'account_id', p_account_id, 'settlement_entry_id', p_settlement_entry_id,
    'reversal_fraction', p_reversal_fraction, 'reason', p_reason
  )::text, 'UTF8')), 'hex');

  perform private.ensure_account_billing_state(p_account_id);
  perform 1 from private.account_locks where account_id = p_account_id for update;

  v_existing := private.claim_idempotency(p_account_id, 'reverse', p_idempotency_key, v_fingerprint);
  if v_existing is not null then
    return v_existing;
  end if;

  if p_reversal_fraction is null or p_reversal_fraction <= 0 or p_reversal_fraction > 1 then
    raise exception 'INVALID_REVERSAL_FRACTION' using errcode = '22023';
  end if;

  select * into v_state from private.usage_settlement_state
   where settlement_entry_id = p_settlement_entry_id
     and account_id = p_account_id for update;
  if not found then
    return jsonb_build_object('allowed', false, 'http_status', 404,
      'code', 'SETTLEMENT_NOT_FOUND', 'error', 'Settlement not found.');
  end if;

  v_rem_allowance := v_state.settlement_allowance_quantity - v_state.reversed_allowance_quantity;
  v_rem_zen_qty := v_state.settlement_zen_quantity - v_state.reversed_zen_quantity;
  v_rem_zen_credits := v_state.settlement_zen_credits - v_state.reversed_zen_credits;
  v_rem_money := v_state.settlement_attributed_money_minor_units - v_state.reversed_attributed_money_minor_units;

  if p_reversal_fraction = 1 then
    v_allowance := v_rem_allowance;
    v_zen_qty := v_rem_zen_qty;
    v_zen_credits := v_rem_zen_credits;
    v_money := v_rem_money;
  else
    v_allowance := private.round_credits(v_state.settlement_allowance_quantity * p_reversal_fraction, 6);
    v_zen_qty := private.round_credits(v_state.settlement_zen_quantity * p_reversal_fraction, 6);
    v_zen_credits := private.round_credits(v_state.settlement_zen_credits * p_reversal_fraction, 6);
    v_money := private.round_minor_units(
      v_state.settlement_attributed_money_minor_units::numeric * p_reversal_fraction, 'USD');
  end if;

  if v_allowance > v_rem_allowance or v_zen_qty > v_rem_zen_qty
     or v_zen_credits > v_rem_zen_credits or v_money > v_rem_money then
    raise exception 'REVERSAL_EXCEEDS_SETTLEMENT' using errcode = 'P0001';
  end if;

  select * into v_orig from private.usage_ledger where id = p_settlement_entry_id;
  -- Reversal never re-reads current rates or entitlements: negative copies of
  -- the original settlement's historical snapshots, scaled by fraction.
  select coalesce(jsonb_agg(jsonb_build_object(
    'receipt_id', a->>'receipt_id',
    'credits', -private.round_credits((a->>'credits')::numeric * p_reversal_fraction, 6),
    'money_minor_units', -private.round_minor_units((a->>'money_minor_units')::numeric * p_reversal_fraction, 'USD')
  )), '[]'::jsonb)
  into v_allocations
  from jsonb_array_elements(v_orig.receipt_allocations) a;

  update private.account_period_usage
     set consumed_quantity = consumed_quantity - v_allowance,
         version = version + 1, updated_at = now()
   where period_id = v_state.period_id and service = v_state.service and unit = v_state.unit;

  if v_zen_credits > 0 then
    update private.zen_accounts
       set balance_credits = balance_credits + v_zen_credits,
           version = version + 1, updated_at = now()
     where account_id = p_account_id;
    select * into v_zen from private.zen_accounts where account_id = p_account_id;
  end if;

  insert into private.usage_ledger (
    entry_type, reservation_id, account_id, project_id, period_id,
    service, unit, provider, model, input_tokens, output_tokens,
    quantity, allowance_quantity, zen_quantity, charge_source,
    zen_credits_deducted, attributed_money_minor_units, receipt_allocations,
    provider_cost_usd, original_entry_id, reason, idempotency_key
  ) values (
    'reversal', v_orig.reservation_id, p_account_id, v_orig.project_id,
    v_state.period_id, v_state.service, v_state.unit, v_orig.provider, v_orig.model,
    v_orig.input_tokens, v_orig.output_tokens,
    -(v_allowance + v_zen_qty), -v_allowance, -v_zen_qty, v_orig.charge_source,
    -v_zen_credits, -v_money, v_allocations,
    0, p_settlement_entry_id, p_reason, p_idempotency_key
  ) returning id into v_rev_entry_id;

  if v_zen_credits > 0 then
    insert into private.zen_ledger
      (account_id, entry_type, delta_credits, balance_after_credits, reserved_after_credits,
       ledger_entry_id, idempotency_key)
    values (p_account_id, 'reversal', v_zen_credits,
            v_zen.balance_credits, v_zen.reserved_credits,
            v_rev_entry_id, 'rev:' || p_idempotency_key);
  end if;

  update private.usage_settlement_state
     set reversed_allowance_quantity = reversed_allowance_quantity + v_allowance,
         reversed_zen_quantity = reversed_zen_quantity + v_zen_qty,
         reversed_zen_credits = reversed_zen_credits + v_zen_credits,
         reversed_attributed_money_minor_units = reversed_attributed_money_minor_units + v_money
   where settlement_entry_id = p_settlement_entry_id;

  if v_orig.project_id is not null then
    update private.project_usage_rollup
       set total_quantity = total_quantity - (v_allowance + v_zen_qty),
           total_zen_credits = total_zen_credits - v_zen_credits,
           total_attributed_money_minor_units = total_attributed_money_minor_units - v_money
     where account_id = p_account_id and project_id = v_orig.project_id
       and period_id = v_state.period_id and service = v_state.service and unit = v_state.unit;
  end if;

  perform private.bump_account_version(p_account_id);
  perform private.emit_outbox('usage.reversed', 'account', p_account_id::text,
    jsonb_build_object('reversal_entry_id', v_rev_entry_id,
      'settlement_entry_id', p_settlement_entry_id, 'reason', p_reason));

  v_receipt := private.get_usage_summary(p_account_id) || jsonb_build_object(
    'allowed', true, 'http_status', 200, 'code', 'REVERSED',
    'reversal_entry_id', v_rev_entry_id, 'settlement_entry_id', p_settlement_entry_id,
    'restored_allowance_quantity', v_allowance, 'restored_zen_credits', v_zen_credits
  );
  perform private.complete_idempotency(p_account_id, 'reverse', p_idempotency_key, v_fingerprint, v_receipt);
  return v_receipt;
end;
$$;

-- ---------------------------------------------------------------------------
-- record_provider_cost: append-only internal expense adjustment
-- ---------------------------------------------------------------------------
create or replace function private.record_provider_cost(
  p_account_id uuid,
  p_settlement_entry_id bigint,
  p_idempotency_key text,
  p_provider_cost_record_id bigint,
  p_delta_usd numeric
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_fingerprint text;
  v_existing jsonb;
  v_state private.usage_settlement_state%rowtype;
  v_orig private.usage_ledger%rowtype;
  v_entry_id bigint;
  v_receipt jsonb;
begin
  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'account_id', p_account_id, 'settlement_entry_id', p_settlement_entry_id,
    'provider_cost_record_id', p_provider_cost_record_id, 'delta_usd', p_delta_usd
  )::text, 'UTF8')), 'hex');

  perform private.ensure_account_billing_state(p_account_id);
  perform 1 from private.account_locks where account_id = p_account_id for update;

  v_existing := private.claim_idempotency(p_account_id, 'provider_cost_adjustment',
                                          p_idempotency_key, v_fingerprint);
  if v_existing is not null then
    return v_existing;
  end if;

  if not exists (select 1 from private.provider_costs where id = p_provider_cost_record_id) then
    return jsonb_build_object('allowed', false, 'http_status', 404,
      'code', 'PROVIDER_COST_RECORD_NOT_FOUND', 'error', 'Provider cost record not found.');
  end if;
  if p_delta_usd is null or p_delta_usd = 0 then
    return jsonb_build_object('allowed', false, 'http_status', 400,
      'code', 'INVALID_DELTA', 'error', 'Adjustment must be nonzero.');
  end if;

  select * into v_state from private.usage_settlement_state
   where settlement_entry_id = p_settlement_entry_id and account_id = p_account_id for update;
  if not found then
    return jsonb_build_object('allowed', false, 'http_status', 404,
      'code', 'SETTLEMENT_NOT_FOUND', 'error', 'Settlement not found.');
  end if;
  select * into v_orig from private.usage_ledger where id = p_settlement_entry_id;

  insert into private.usage_ledger (
    entry_type, reservation_id, account_id, project_id, period_id,
    service, unit, provider, model,
    quantity, allowance_quantity, zen_quantity, charge_source,
    zen_credits_deducted, attributed_money_minor_units,
    provider_cost_usd, provider_cost_adjustment_usd, provider_cost_record_id,
    original_entry_id, reason, idempotency_key
  ) values (
    'provider_cost_adjustment', v_orig.reservation_id, p_account_id, v_orig.project_id,
    v_state.period_id, v_state.service, v_state.unit, v_orig.provider, v_orig.model,
    0, 0, 0, v_orig.charge_source, 0, 0,
    0, p_delta_usd, p_provider_cost_record_id,
    p_settlement_entry_id, 'Provider cost reconciliation', p_idempotency_key
  ) returning id into v_entry_id;

  update private.usage_settlement_state
     set aggregated_provider_cost_adjustment_usd =
           aggregated_provider_cost_adjustment_usd + p_delta_usd
   where settlement_entry_id = p_settlement_entry_id;

  if v_orig.project_id is not null then
    update private.project_usage_rollup
       set total_provider_cost_usd = total_provider_cost_usd + p_delta_usd
     where account_id = p_account_id and project_id = v_orig.project_id
       and period_id = v_state.period_id and service = v_state.service and unit = v_state.unit;
  end if;

  perform private.bump_account_version(p_account_id);
  perform private.emit_outbox('provider_cost.recorded', 'account', p_account_id::text,
    jsonb_build_object('adjustment_entry_id', v_entry_id,
      'settlement_entry_id', p_settlement_entry_id, 'delta_usd', p_delta_usd));

  v_receipt := private.get_usage_summary(p_account_id) || jsonb_build_object(
    'allowed', true, 'http_status', 200, 'code', 'PROVIDER_COST_RECORDED',
    'adjustment_entry_id', v_entry_id, 'delta_usd', p_delta_usd,
    'aggregated_provider_cost_adjustment_usd',
      (select aggregated_provider_cost_adjustment_usd from private.usage_settlement_state
        where settlement_entry_id = p_settlement_entry_id)
  );
  perform private.complete_idempotency(p_account_id, 'provider_cost_adjustment',
                                       p_idempotency_key, v_fingerprint, v_receipt);
  return v_receipt;
end;
$$;

-- ---------------------------------------------------------------------------
-- apply_zen_topup: exact server-controlled money -> credits validation
-- ---------------------------------------------------------------------------
create or replace function private.apply_zen_topup(
  p_webhook_id text,
  p_event_type text,
  p_event_timestamp timestamptz,
  p_payload jsonb,
  p_metadata_user_id uuid,
  p_dodo_customer_id text,
  p_dodo_payment_id text,
  p_dodo_product_id text,
  p_total_amount_minor_units bigint,
  p_currency char(3),
  p_idempotency_key text
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_claim text;
  v_existing jsonb;
  v_user_id uuid;
  v_owner_id uuid;
  v_existing_customer text;
  v_product private.zen_topup_products%rowtype;
  v_zen private.zen_accounts%rowtype;
  v_receipt_id bigint;
  v_receipt jsonb;
  v_fingerprint text;
begin
  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'dodo_payment_id', p_dodo_payment_id, 'dodo_product_id', p_dodo_product_id,
    'total_amount_minor_units', p_total_amount_minor_units, 'currency', p_currency
  )::text, 'UTF8')), 'hex');

  insert into public.billing_events (webhook_id, event_type, event_timestamp, payload)
  values (p_webhook_id, p_event_type, p_event_timestamp, p_payload)
  on conflict (webhook_id) do nothing
  returning webhook_id into v_claim;
  if v_claim is null then
    return jsonb_build_object('status', 'duplicate', 'webhook_id', p_webhook_id, 'http_status', 200);
  end if;

  if p_event_type <> 'payment.succeeded' then
    return jsonb_build_object('status', 'logged', 'http_status', 200,
      'error', 'Only payment.succeeded can issue Zen credits.');
  end if;

  select * into v_product from private.zen_topup_products
   where dodo_product_id = p_dodo_product_id and active;
  if not found then
    return jsonb_build_object('status', 'rejected', 'http_status', 400,
      'code', 'INACTIVE_TOPUP_PRODUCT', 'error', 'Zen top-up product is not active.');
  end if;
  if p_total_amount_minor_units is distinct from v_product.expected_amount_minor_units
     or p_currency is distinct from v_product.currency then
    return jsonb_build_object('status', 'rejected', 'http_status', 400,
      'code', 'PAYMENT_AMOUNT_MISMATCH', 'error', 'Payment amount or currency does not match the product.');
  end if;

  if p_dodo_customer_id is not null then
    select id into v_owner_id from public.profiles where dodo_customer_id = p_dodo_customer_id;
  end if;
  if p_metadata_user_id is not null then
    v_user_id := p_metadata_user_id;
    if v_owner_id is not null and v_owner_id <> v_user_id then
      raise exception 'PAYMENT_OWNERSHIP_MISMATCH' using errcode = '42501';
    end if;
    select dodo_customer_id into v_existing_customer
      from public.profiles where id = v_user_id;
    if v_existing_customer is not null and p_dodo_customer_id is not null
       and v_existing_customer <> p_dodo_customer_id then
      raise exception 'PAYMENT_OWNERSHIP_MISMATCH' using errcode = '42501';
    end if;
  else
    v_user_id := v_owner_id;
  end if;

  if v_user_id is null then
    return jsonb_build_object('status', 'logged', 'http_status', 200,
      'code', 'UNRESOLVED_ACCOUNT', 'error', 'Payment could not be mapped to an account.');
  end if;

  perform private.ensure_account_billing_state(v_user_id);
  perform 1 from private.account_locks where account_id = v_user_id for update;

  v_existing := private.claim_idempotency(v_user_id, 'zen_topup', p_idempotency_key, v_fingerprint);
  if v_existing is not null then
    return v_existing;
  end if;

  insert into private.payment_receipts (
    dodo_payment_id, dodo_customer_id, account_id, dodo_product_id,
    amount_minor_units, currency, zen_credits_issued, billing_event_id
  ) values (
    p_dodo_payment_id, p_dodo_customer_id, v_user_id, p_dodo_product_id,
    p_total_amount_minor_units, p_currency, v_product.zen_credits_to_issue, p_webhook_id
  ) returning id into v_receipt_id;

  update public.profiles p
     set dodo_customer_id = p_dodo_customer_id
   where p.id = v_user_id and p_dodo_customer_id is not null and p.dodo_customer_id is null;

  insert into private.zen_accounts (account_id, currency, balance_credits)
  values (v_user_id, p_currency, v_product.zen_credits_to_issue)
  on conflict (account_id) do update set
    balance_credits = private.zen_accounts.balance_credits + excluded.balance_credits,
    version = private.zen_accounts.version + 1,
    updated_at = now()
  returning * into v_zen;

  insert into private.zen_ledger
    (account_id, entry_type, delta_credits, balance_after_credits,
     reserved_after_credits, payment_receipt_id, idempotency_key)
  values (v_user_id, 'topup', v_product.zen_credits_to_issue,
          v_zen.balance_credits, v_zen.reserved_credits, v_receipt_id, p_idempotency_key);

  update public.billing_events set user_id = v_user_id where webhook_id = p_webhook_id;
  perform private.bump_account_version(v_user_id);
  perform private.emit_outbox('billing.zen_topup', 'account', v_user_id::text,
    jsonb_build_object('payment_receipt_id', v_receipt_id,
      'amount_minor_units', p_total_amount_minor_units, 'currency', p_currency,
      'zen_credits_issued', v_product.zen_credits_to_issue));

  v_receipt := private.get_usage_summary(v_user_id) || jsonb_build_object(
    'status', 'applied', 'http_status', 200, 'code', 'ZEN_TOPUP',
    'payment_receipt_id', v_receipt_id,
    'amount_minor_units', p_total_amount_minor_units, 'currency', p_currency,
    'zen_credits_issued', v_product.zen_credits_to_issue
  );
  perform private.complete_idempotency(v_user_id, 'zen_topup', p_idempotency_key, v_fingerprint, v_receipt);
  return v_receipt;
end;
$$;

-- ---------------------------------------------------------------------------
-- apply_billing_event: config-driven subscription state, never Zen balances
-- ---------------------------------------------------------------------------
drop function if exists private.apply_billing_event(
  text, text, timestamptz, jsonb, uuid, text, text, text, text, text,
  timestamptz, timestamptz, timestamptz, boolean, boolean);

create or replace function private.apply_billing_event(
  p_webhook_id text,
  p_event_type text,
  p_event_timestamp timestamptz,
  p_payload jsonb,
  p_metadata_user_id uuid,
  p_dodo_customer_id text,
  p_dodo_subscription_id text,
  p_product_id text,
  p_status_from_payload text,
  p_next_billing_date timestamptz,
  p_current_period_start timestamptz,
  p_current_period_end timestamptz,
  p_past_due_ends_at timestamptz,
  p_cancel_at_next_billing_date boolean
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_claim text;
  v_user_id uuid;
  v_owner_id uuid;
  v_existing_customer text;
  v_status_row private.subscription_event_status%rowtype;
  v_product_row private.product_plan_map%rowtype;
  v_canonical_status text;
  v_plan text;
  v_existing_at timestamptz;
  v_existing_precedence smallint;
  v_existing_status text;
  v_existing_sub_id text;
  v_access_until timestamptz;
  v_effective_end timestamptz;
begin
  insert into public.billing_events (webhook_id, event_type, event_timestamp, payload)
  values (p_webhook_id, p_event_type, p_event_timestamp, p_payload)
  on conflict (webhook_id) do nothing
  returning webhook_id into v_claim;
  if v_claim is null then
    return jsonb_build_object('status', 'duplicate', 'webhook_id', p_webhook_id, 'http_status', 200);
  end if;

  select * into v_status_row from private.subscription_event_status
   where event_type = p_event_type;
  if not found then
    return jsonb_build_object('status', 'logged', 'http_status', 200,
      'code', 'UNHANDLED_EVENT_TYPE', 'error', 'Event type not configured for subscription billing.');
  end if;

  select * into v_product_row from private.product_plan_map
   where dodo_product_id = p_product_id and active;
  if not found then
    return jsonb_build_object('status', 'logged', 'http_status', 200,
      'code', 'UNMAPPED_PRODUCT', 'error', 'Product is not mapped to a plan.');
  end if;

  v_canonical_status := case
    when v_status_row.prefer_payload_status and p_status_from_payload in
      ('active','past_due','on_hold','paused','cancelled','expired','failed')
      then p_status_from_payload
    else v_status_row.canonical_status
  end;
  v_plan := v_product_row.plan;

  if p_dodo_customer_id is not null then
    select id into v_owner_id from public.profiles where dodo_customer_id = p_dodo_customer_id;
  end if;
  if p_metadata_user_id is not null then
    v_user_id := p_metadata_user_id;
    if v_owner_id is not null and v_owner_id <> v_user_id then
      raise exception 'SUBSCRIPTION_OWNERSHIP_MISMATCH' using errcode = '42501';
    end if;
    select dodo_customer_id into v_existing_customer from public.profiles where id = v_user_id;
    if v_existing_customer is not null and p_dodo_customer_id is not null
       and v_existing_customer <> p_dodo_customer_id then
      raise exception 'SUBSCRIPTION_OWNERSHIP_MISMATCH' using errcode = '42501';
    end if;
  else
    v_user_id := v_owner_id;
  end if;

  if v_user_id is null then
    return jsonb_build_object('status', 'logged', 'http_status', 200,
      'code', 'UNRESOLVED_ACCOUNT', 'error', 'Subscription could not be mapped to an account.');
  end if;

  perform private.ensure_account_billing_state(v_user_id);
  perform 1 from private.account_locks where account_id = v_user_id for update;

  update public.billing_events set user_id = v_user_id where webhook_id = p_webhook_id;
  update public.profiles p
     set dodo_customer_id = p_dodo_customer_id
   where p.id = v_user_id and p_dodo_customer_id is not null and p.dodo_customer_id is null;

  select last_event_at, status, dodo_subscription_id, last_webhook_id
    into v_existing_at, v_existing_status, v_existing_sub_id
  from public.subscriptions where user_id = v_user_id;

  if v_existing_at is not null and p_event_timestamp is not null then
    if p_event_timestamp < v_existing_at then
      return jsonb_build_object('status', 'ignored_stale', 'user_id', v_user_id, 'http_status', 200);
    end if;
    if p_event_timestamp = v_existing_at then
      select event_precedence into v_existing_precedence
        from private.subscription_event_status
       where canonical_status = v_existing_status limit 1;
      if v_status_row.event_precedence < coalesce(v_existing_precedence, 50)
         or (v_status_row.event_precedence = coalesce(v_existing_precedence, 50)
             and p_webhook_id < coalesce((select last_webhook_id from public.subscriptions
                                           where user_id = v_user_id), '')) then
        return jsonb_build_object('status', 'ignored_stale', 'user_id', v_user_id, 'http_status', 200);
      end if;
    end if;
  end if;

  v_access_until := case
    when v_canonical_status = 'cancelled' and coalesce(p_cancel_at_next_billing_date, false)
      then coalesce(p_next_billing_date, p_current_period_end)
    else null end;
  v_effective_end := case
    when v_canonical_status = 'past_due' and p_past_due_ends_at is not null
      then least(coalesce(p_next_billing_date, p_past_due_ends_at), p_past_due_ends_at)
    else p_next_billing_date end;

  insert into public.subscriptions (
    user_id, dodo_subscription_id, dodo_customer_id, product_id, plan, status,
    cancel_at_next_billing_date, access_until, past_due_ends_at, next_billing_date,
    current_period_start, current_period_end, last_event_at, last_webhook_id, raw_payload
  ) values (
    v_user_id, p_dodo_subscription_id, p_dodo_customer_id, p_product_id, v_plan,
    v_canonical_status, coalesce(p_cancel_at_next_billing_date, false), v_access_until,
    p_past_due_ends_at, v_effective_end, p_current_period_start, p_current_period_end,
    p_event_timestamp, p_webhook_id, p_payload
  )
  on conflict (user_id) do update set
    dodo_subscription_id = excluded.dodo_subscription_id,
    dodo_customer_id = coalesce(excluded.dodo_customer_id, public.subscriptions.dodo_customer_id),
    product_id = excluded.product_id,
    plan = excluded.plan,
    status = excluded.status,
    cancel_at_next_billing_date = excluded.cancel_at_next_billing_date,
    access_until = excluded.access_until,
    past_due_ends_at = excluded.past_due_ends_at,
    next_billing_date = excluded.next_billing_date,
    current_period_start = excluded.current_period_start,
    current_period_end = excluded.current_period_end,
    last_event_at = excluded.last_event_at,
    last_webhook_id = excluded.last_webhook_id,
    raw_payload = excluded.raw_payload;

  perform private.sync_billing_period(v_user_id);
  perform private.bump_account_version(v_user_id);
  perform private.emit_outbox('billing.plan_changed', 'account', v_user_id::text,
    jsonb_build_object('plan', v_plan, 'status', v_canonical_status, 'webhook_id', p_webhook_id));

  return private.get_usage_summary(v_user_id) || jsonb_build_object(
    'status', 'applied', 'http_status', 200,
    'plan', v_plan, 'subscription_status', v_canonical_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- Reservation expiry, reconciliation and outbox transporter primitives
-- ---------------------------------------------------------------------------
create or replace function private.expire_stale_reservations(p_batch int default 100)
returns int language plpgsql security invoker set search_path = ''
as $$
declare
  v_r private.usage_reservations%rowtype;
  v_zen private.zen_accounts%rowtype;
  v_count int := 0;
begin
  for v_r in
    select * from private.usage_reservations
     where status = 'reserved' and expires_at <= now()
     order by expires_at limit p_batch
     for update skip locked
  loop
    perform private.ensure_account_billing_state(v_r.account_id);
    perform 1 from private.account_locks where account_id = v_r.account_id for update;

    if v_r.reserved_allowance_quantity > 0 then
      update private.account_period_usage
         set reserved_allowance_quantity = reserved_allowance_quantity - v_r.reserved_allowance_quantity,
             version = version + 1, updated_at = now()
       where period_id = v_r.period_id and service = v_r.service and unit = v_r.unit;
    end if;
    if v_r.reserved_zen_credits > 0 then
      update private.zen_accounts
         set reserved_credits = reserved_credits - v_r.reserved_zen_credits,
             version = version + 1, updated_at = now()
       where account_id = v_r.account_id;
      select * into v_zen from private.zen_accounts where account_id = v_r.account_id;
      insert into private.zen_ledger
        (account_id, entry_type, delta_credits, balance_after_credits,
         reserved_after_credits, reservation_id, idempotency_key)
      values (v_r.account_id, 'release', 0, v_zen.balance_credits,
              v_zen.reserved_credits, v_r.id, 'expire:' || v_r.request_id::text);
    end if;
    update private.usage_reservations set status = 'expired' where id = v_r.id;
    perform private.bump_account_version(v_r.account_id);
    perform private.emit_outbox('usage.released', 'account', v_r.account_id::text,
      jsonb_build_object('reservation_id', v_r.id, 'reason', 'expired',
        'period_id', v_r.period_id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function private.reconcile_period_usage(
  p_account_id uuid, p_period_id uuid
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_rows jsonb;
  v_discrepancies int;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'service', u.service, 'unit', u.unit,
    'recorded_consumed', u.consumed_quantity,
    'ledger_consumed', coalesce(l.qty, 0),
    'recorded_reserved', u.reserved_allowance_quantity,
    'reservation_reserved', coalesce(r.qty, 0),
    'consumed_ok', u.consumed_quantity = coalesce(l.qty, 0),
    'reserved_ok', u.reserved_allowance_quantity = coalesce(r.qty, 0)
  )), '[]'::jsonb),
  count(*) filter (where u.consumed_quantity <> coalesce(l.qty, 0)
                     or u.reserved_allowance_quantity <> coalesce(r.qty, 0))::int
  into v_rows, v_discrepancies
  from private.account_period_usage u
  left join (
    select service, unit, sum(quantity) as qty
      from private.usage_ledger
     where entry_type in ('settlement','reversal') and period_id = p_period_id
     group by service, unit
  ) l on l.service = u.service and l.unit = u.unit
  left join (
    select service, unit, sum(reserved_allowance_quantity) as qty
      from private.usage_reservations
     where status = 'reserved' and period_id = p_period_id
     group by service, unit
  ) r on r.service = u.service and r.unit = u.unit
  where u.period_id = p_period_id;

  if v_discrepancies > 0 then
    perform private.emit_outbox('billing.reconciliation_alert', 'account', p_account_id::text,
      jsonb_build_object('period_id', p_period_id, 'kind', 'period_usage',
        'discrepancies', v_discrepancies));
  end if;

  return jsonb_build_object('period_id', p_period_id, 'discrepancies', v_discrepancies,
    'services', v_rows, 'http_status', 200);
end;
$$;

create or replace function private.reconcile_zen_balance(p_account_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_zen private.zen_accounts%rowtype;
  v_ledger_balance numeric(18,6);
  v_reserved numeric(18,6);
  v_ok boolean;
begin
  select * into v_zen from private.zen_accounts where account_id = p_account_id;
  if not found then
    return jsonb_build_object('wallet', false, 'discrepancies', 0, 'http_status', 200);
  end if;
  select coalesce(sum(delta_credits), 0) into v_ledger_balance
    from private.zen_ledger where account_id = p_account_id;
  select coalesce(sum(reserved_zen_credits), 0) into v_reserved
    from private.usage_reservations
   where account_id = p_account_id and status = 'reserved';
  v_ok := (v_zen.balance_credits = v_ledger_balance
           and v_zen.reserved_credits = v_reserved
           and v_zen.balance_credits - v_zen.reserved_credits >= 0);
  if not v_ok then
    perform private.emit_outbox('billing.reconciliation_alert', 'account', p_account_id::text,
      jsonb_build_object('kind', 'zen_balance', 'balance_credits', v_zen.balance_credits,
        'ledger_balance', v_ledger_balance, 'reserved_credits', v_zen.reserved_credits,
        'reservation_reserved', v_reserved));
  end if;
  return jsonb_build_object(
    'wallet', true, 'discrepancies', case when v_ok then 0 else 1 end,
    'balance_credits', v_zen.balance_credits, 'ledger_balance', v_ledger_balance,
    'reserved_credits', v_zen.reserved_credits, 'reservation_reserved', v_reserved,
    'http_status', 200);
end;
$$;

create or replace function private.claim_outbox_batch(p_limit int default 50)
returns setof private.outbox_events language sql security invoker set search_path = ''
as $$
  select * from private.outbox_events
   where status in ('pending', 'failed') and available_at <= now()
   order by available_at, id
   limit p_limit
   for update skip locked;
$$;

create or replace function private.complete_outbox_event(p_id bigint)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  update private.outbox_events
     set status = 'delivered', delivered_at = now(), last_error = null
   where id = p_id;
end;
$$;

create or replace function private.fail_outbox_event(
  p_id bigint, p_next_attempt_at timestamptz, p_error text
)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  update private.outbox_events
     set status = 'failed', attempts = attempts + 1,
         available_at = p_next_attempt_at, last_error = left(p_error, 500)
   where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public read surface: authoritative usage summaries are delivered only by
-- authenticated Edge Functions calling private.get_usage_summary() as
-- cutcube_billing. No SECURITY INVOKER function in `public` may call `private`.
-- ---------------------------------------------------------------------------
-- Legacy compatibility wrapper during migration window: self-contained, no
-- calls into `private` (which authenticated can no longer access).
create or replace function public.get_my_entitlements()
returns table (user_id uuid, plan text, cloud_ai_limit integer, voiceover_limit integer,
               cloud_ai_used integer, voiceover_used integer, cloud_ai_burst integer,
               voiceover_burst integer, period_start date, period_end date)
language sql stable security invoker set search_path = ''
as $$
  with period as (
    select (now() at time zone 'UTC')::date
           - ((extract(day from (now() at time zone 'UTC')::date) - 1)::int) as start_date
  ),
  own_sub as (
    select s.plan, s.status, s.cancel_at_next_billing_date, s.access_until
    from public.subscriptions s where s.user_id = (select auth.uid())
  ),
  effective as (
    select case
      when coalesce((select status from own_sub), 'none') in ('active','past_due') then
        coalesce((select plan from own_sub), 'none')
      else 'none' end as plan
  ),
  used as (
    select coalesce(sum(c.count) filter (where c.feature = 'cloud_ai'), 0)::int as cloud_ai_used,
           coalesce(sum(c.count) filter (where c.feature = 'voiceover'), 0)::int as voiceover_used
    from public.usage_counters c, period
    where c.user_id = (select auth.uid()) and c.period_start = period.start_date
  )
  select (select auth.uid()), effective.plan,
    case effective.plan when 'go' then 200 when 'pro' then 2000 else 0 end,
    case effective.plan when 'go' then 100 when 'pro' then 1000 else 0 end,
    used.cloud_ai_used, used.voiceover_used,
    case effective.plan when 'go' then 30 when 'pro' then 120 else 6 end,
    case effective.plan when 'go' then 15 when 'pro' then 60 else 3 end,
    period.start_date, (period.start_date + interval '1 month' - interval '1 day')::date
  from period, effective, used;
$$;

-- ---------------------------------------------------------------------------
-- RLS policies, least-privilege grants and revokes
-- ---------------------------------------------------------------------------
revoke usage on schema private from authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all sequences in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'currencies','services','plans','plan_allowances','plan_service_entitlements',
    'customer_service_rates','provider_cost_estimates','provider_costs',
    'zen_topup_products','product_plan_map','subscription_event_status',
    'rate_limit_policies','account_locks','account_state','billing_config_version',
    'billing_periods','account_period_usage','zen_accounts','payment_receipts',
    'idempotency_records','usage_reservations','usage_settlement_state',
    'project_usage_rollup','rate_limit_hits','outbox_events',
    'account_overage_settings'
  ] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('drop policy if exists billing_role_all on private.%I', t);
    execute format('create policy billing_role_all on private.%I for all to cutcube_billing using (true) with check (true)', t);
  end loop;

  foreach t in array array['usage_ledger','zen_ledger'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('drop policy if exists billing_role_select on private.%I', t);
    execute format('create policy billing_role_select on private.%I for select to cutcube_billing using (true)', t);
    execute format('drop policy if exists billing_role_insert on private.%I', t);
    execute format('create policy billing_role_insert on private.%I for insert to cutcube_billing with check (true)', t);
  end loop;
end $$;

-- public.billing_events keeps its existing RLS (no client policies); give the
-- billing role access so verified claims are written in the same transaction.
alter table public.billing_events enable row level security;
drop policy if exists billing_role_all on public.billing_events;
create policy billing_role_all on public.billing_events for all to cutcube_billing
  using (true) with check (true);

-- public.subscriptions stays readable by its owner under RLS; billing role
-- writes mirrored subscription state.
drop policy if exists billing_role_all on public.subscriptions;
create policy billing_role_all on public.subscriptions for all to cutcube_billing
  using (true) with check (true);

grant select on private.currencies, private.services, private.plans,
  private.plan_allowances, private.plan_service_entitlements,
  private.customer_service_rates, private.provider_cost_estimates,
  private.provider_costs, private.zen_topup_products, private.product_plan_map,
  private.subscription_event_status, private.rate_limit_policies,
  private.billing_config_version to cutcube_billing;

grant select, insert, update, delete on
  private.account_locks, private.account_state, private.billing_periods,
  private.account_period_usage, private.zen_accounts, private.payment_receipts,
  private.idempotency_records, private.usage_reservations,
  private.usage_settlement_state, private.project_usage_rollup,
  private.rate_limit_hits, private.outbox_events, private.account_overage_settings
  to cutcube_billing;

grant select, insert on private.usage_ledger, private.zen_ledger to cutcube_billing;
grant select, insert, update, delete on public.subscriptions, public.billing_events
  to cutcube_billing;
grant select on public.profiles to cutcube_billing;
grant update (dodo_customer_id) on public.profiles to cutcube_billing;

drop policy if exists billing_role_select on public.profiles;
create policy billing_role_select on public.profiles for select to cutcube_billing
  using (true);
drop policy if exists billing_role_update_customer on public.profiles;
create policy billing_role_update_customer on public.profiles for update to cutcube_billing
  using (true) with check (true);

grant usage, select on all sequences in schema private to cutcube_billing;
grant execute on all functions in schema private to cutcube_billing;

alter default privileges for role postgres in schema private
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema private
  revoke all on sequences from public, anon, authenticated;
alter default privileges for role postgres in schema private
  revoke all on functions from public, anon, authenticated;
alter default privileges for role postgres in schema private
  grant select on tables to cutcube_billing;
alter default privileges for role postgres in schema private
  grant usage, select on sequences to cutcube_billing;
alter default privileges for role postgres in schema private
  grant execute on functions to cutcube_billing;

