-- CutCube billing: authenticated subscription cancellation, reactivation and
-- refund requests. Provider calls happen in Edge Functions; these functions
-- record authoritative state and idempotent receipts under the billing role.
--
-- Rollback:
--   drop function if exists private.apply_refund_event(text, text, text, bigint, char);
--   drop function if exists private.apply_subscription_change(uuid, text, text, text, text, text, boolean, timestamptz, timestamptz, timestamptz);
--   drop function if exists private.record_refund_action(uuid, text, text, text, text, bigint, char, text, text, text, text, jsonb);
--   drop function if exists private.get_management_action(uuid, text, text);
--   drop function if exists private.get_subscription_management(uuid);
--   drop table if exists private.billing_management_actions;

create table private.billing_management_actions (
  id bigint generated always as identity primary key,
  account_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('cancel', 'resume', 'refund')),
  idempotency_key text not null,
  request_fingerprint text not null,
  dodo_reference text,
  dodo_payment_id text,
  amount_minor_units bigint check (amount_minor_units is null or amount_minor_units > 0),
  currency char(3) references private.currencies(code),
  reason text,
  status text not null check (status in ('succeeded', 'pending', 'failed')),
  provider_status text,
  error text,
  receipt jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, action, idempotency_key)
);
create index billing_management_actions_account_idx
  on private.billing_management_actions (account_id, created_at desc);
create index billing_management_actions_refund_reference_idx
  on private.billing_management_actions (dodo_reference)
  where action = 'refund' and dodo_reference is not null;

alter table private.billing_management_actions enable row level security;
drop policy if exists billing_role_all on private.billing_management_actions;
create policy billing_role_all on private.billing_management_actions
  for all to cutcube_billing using (true) with check (true);
grant select, insert, update on private.billing_management_actions to cutcube_billing;
grant usage, select on sequence private.billing_management_actions_id_seq to cutcube_billing;

create or replace function private.get_subscription_management(p_account_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'plan', coalesce(s.plan, 'none'),
    'status', coalesce(s.status, 'none'),
    'dodo_subscription_id', s.dodo_subscription_id,
    'dodo_customer_id', coalesce(s.dodo_customer_id, p.dodo_customer_id),
    'product_id', s.product_id,
    'cancel_at_next_billing_date', coalesce(s.cancel_at_next_billing_date, false),
    'access_until', s.access_until,
    'next_billing_date', s.next_billing_date,
    'current_period_start', s.current_period_start,
    'current_period_end', s.current_period_end,
    'has_subscription', s.dodo_subscription_id is not null and s.plan in ('go', 'pro'),
    'refunds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.dodo_reference,
        'paymentId', a.dodo_payment_id,
        'amountMinor', a.amount_minor_units,
        'currency', a.currency,
        'reason', a.reason,
        'status', a.status,
        'providerStatus', a.provider_status,
        'createdAt', a.created_at
      ) order by a.created_at desc)
      from private.billing_management_actions a
      where a.account_id = p_account_id and a.action = 'refund'
        and a.dodo_reference is not null
    ), '[]'::jsonb)
  )
  from (select 1) base
  left join public.profiles p on p.id = p_account_id
  left join public.subscriptions s on s.user_id = p_account_id;
$$;

create or replace function private.get_management_action(
  p_account_id uuid, p_action text, p_idempotency_key text
)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
      'found', true,
      'fingerprint', a.request_fingerprint,
      'status', a.status,
      'receipt', a.receipt,
      'provider_status', a.provider_status,
      'dodo_reference', a.dodo_reference,
      'amount_minor_units', a.amount_minor_units,
      'currency', a.currency,
      'error', a.error
    )
    from private.billing_management_actions a
    where a.account_id = p_account_id and a.action = p_action
      and a.idempotency_key = p_idempotency_key),
    jsonb_build_object('found', false)
  );
$$;

create or replace function private.apply_subscription_change(
  p_account_id uuid,
  p_action text,
  p_idempotency_key text,
  p_request_fingerprint text,
  p_dodo_subscription_id text,
  p_status text,
  p_cancel_at_next_billing_date boolean,
  p_next_billing_date timestamptz,
  p_current_period_start timestamptz,
  p_current_period_end timestamptz
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_existing private.billing_management_actions%rowtype;
  v_sub public.subscriptions%rowtype;
  v_access_until timestamptz;
  v_receipt jsonb;
begin
  if p_action not in ('cancel', 'resume') then
    return jsonb_build_object('ok', false, 'http_status', 400,
      'code', 'INVALID_ACTION', 'error', 'Unsupported subscription action.');
  end if;

  perform private.ensure_account_billing_state(p_account_id);
  perform 1 from private.account_locks where account_id = p_account_id for update;

  select * into v_existing from private.billing_management_actions
   where account_id = p_account_id and action = p_action
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_fingerprint <> p_request_fingerprint then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    return v_existing.receipt;
  end if;

  select * into v_sub from public.subscriptions
   where user_id = p_account_id for update;
  if not found or v_sub.dodo_subscription_id is null
     or v_sub.dodo_subscription_id <> p_dodo_subscription_id then
    return jsonb_build_object('ok', false, 'http_status', 409,
      'code', 'SUBSCRIPTION_NOT_FOUND', 'error', 'No matching subscription was found.');
  end if;

  v_access_until := case
    when coalesce(p_cancel_at_next_billing_date, false)
      then coalesce(v_sub.current_period_end, p_current_period_end,
                    p_next_billing_date, v_sub.next_billing_date)
    else null end;

  update public.subscriptions
     set status = coalesce(
           p_status,
           case when p_action = 'cancel' then 'cancelled' else 'active' end
         ),
         cancel_at_next_billing_date = coalesce(p_cancel_at_next_billing_date, false),
         next_billing_date = coalesce(p_next_billing_date, next_billing_date),
         current_period_start = coalesce(p_current_period_start, current_period_start),
         current_period_end = coalesce(p_current_period_end, current_period_end),
         access_until = v_access_until,
         updated_at = now()
   where user_id = p_account_id
   returning * into v_sub;

  perform private.sync_billing_period(p_account_id);
  perform private.bump_account_version(p_account_id);
  perform private.emit_outbox('billing.subscription_managed', 'account', p_account_id::text,
    jsonb_build_object('action', p_action, 'status', v_sub.status,
      'cancel_at_next_billing_date', v_sub.cancel_at_next_billing_date,
      'access_until', v_sub.access_until));

  v_receipt := jsonb_build_object(
    'ok', true, 'http_status', 200, 'action', p_action,
    'subscription', jsonb_build_object(
      'plan', v_sub.plan,
      'status', v_sub.status,
      'cancelAtNextBillingDate', v_sub.cancel_at_next_billing_date,
      'accessUntil', v_sub.access_until,
      'nextBillingDate', v_sub.next_billing_date,
      'currentPeriodStart', v_sub.current_period_start,
      'currentPeriodEnd', v_sub.current_period_end,
      'hasSubscription', true
    )
  );

  insert into private.billing_management_actions (
    account_id, action, idempotency_key, request_fingerprint,
    dodo_reference, status, provider_status, receipt
  ) values (
    p_account_id, p_action, p_idempotency_key, p_request_fingerprint,
    p_dodo_subscription_id, 'succeeded', v_sub.status, v_receipt
  );
  return v_receipt;
end;
$$;

create or replace function private.record_refund_action(
  p_account_id uuid,
  p_idempotency_key text,
  p_request_fingerprint text,
  p_dodo_payment_id text,
  p_dodo_refund_id text,
  p_amount_minor_units bigint,
  p_currency char(3),
  p_reason text,
  p_status text,
  p_provider_status text,
  p_error text,
  p_receipt jsonb
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_existing private.billing_management_actions%rowtype;
begin
  perform private.ensure_account_billing_state(p_account_id);
  perform 1 from private.account_locks where account_id = p_account_id for update;

  select * into v_existing from private.billing_management_actions
   where account_id = p_account_id and action = 'refund'
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_fingerprint <> p_request_fingerprint then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    return v_existing.receipt;
  end if;

  insert into private.billing_management_actions (
    account_id, action, idempotency_key, request_fingerprint,
    dodo_reference, dodo_payment_id, amount_minor_units, currency, reason,
    status, provider_status, error, receipt
  ) values (
    p_account_id, 'refund', p_idempotency_key, p_request_fingerprint,
    p_dodo_refund_id, p_dodo_payment_id, p_amount_minor_units, p_currency, p_reason,
    p_status, p_provider_status, p_error, p_receipt
  );

  perform private.bump_account_version(p_account_id);
  perform private.emit_outbox('billing.refund_requested', 'account', p_account_id::text,
    jsonb_build_object('payment_id', p_dodo_payment_id, 'refund_id', p_dodo_refund_id,
      'amount_minor_units', p_amount_minor_units, 'currency', p_currency,
      'status', p_status));
  return p_receipt;
end;
$$;

create or replace function private.apply_refund_event(
  p_dodo_refund_id text,
  p_status text,
  p_provider_status text,
  p_amount_minor_units bigint,
  p_currency char(3)
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_row private.billing_management_actions%rowtype;
begin
  select * into v_row from private.billing_management_actions
   where action = 'refund' and dodo_reference = p_dodo_refund_id
   for update;
  if not found then
    return jsonb_build_object('status', 'ignored', 'reason', 'unknown_refund');
  end if;

  update private.billing_management_actions
     set status = coalesce(p_status, status),
         provider_status = coalesce(p_provider_status, provider_status),
         amount_minor_units = coalesce(p_amount_minor_units, amount_minor_units),
         currency = coalesce(p_currency, currency),
         receipt = case
           when receipt ? 'refund' and p_status is not null
             then jsonb_set(receipt, '{refund,status}', to_jsonb(p_status), false)
           else receipt end,
         updated_at = now()
   where id = v_row.id;

  perform private.bump_account_version(v_row.account_id);
  return jsonb_build_object('ok', true, 'status', coalesce(p_status, v_row.status),
    'account_id', v_row.account_id);
end;
$$;
