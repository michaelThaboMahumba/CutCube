-- CutCube: server-side entitlements, idempotent billing application,
-- usage quotas and burst rate limits.
--
-- All functions that write state live in the unexposed `private` schema,
-- are SECURITY INVOKER (no privilege escalation), and grant EXECUTE only to
-- service_role. Edge functions verify signatures/JWTs with server-side keys
-- before calling them. The client can call only `public.get_my_entitlements()`.
--
-- Rollback:
--   drop function if exists public.get_my_entitlements();
--   drop function if exists private.entitlements_for_user(uuid);
--   drop function if exists private.apply_billing_event(text, text, timestamptz, jsonb, uuid, text, text, text, text, text, timestamptz, timestamptz, timestamptz, boolean, boolean);
--   drop function if exists private.check_rate_limit(uuid, text, integer, integer);
--   drop function if exists private.check_quota(uuid, text);
--   drop function if exists private.consume_quota(uuid, text, integer);
--   drop function if exists private.quota_snapshot(uuid, text);
--   drop function if exists private.effective_plan(text, text, boolean, timestamptz);
--   drop function if exists private.plan_entitlements(text);

-- SECURITY INVOKER helpers below are called by public.get_my_entitlements();
-- granting USAGE on the schema does not grant access to any private table.
grant usage on schema private to authenticated;

create or replace function private.plan_entitlements(p_plan text)
returns table (
  cloud_ai_limit integer,
  voiceover_limit integer,
  cloud_ai_burst integer,
  voiceover_burst integer
)
language sql
immutable
security invoker
set search_path = ''
as $$
  select
    case p_plan when 'creator' then 200 when 'studio' then 2000 else 10 end,
    case p_plan when 'creator' then 100 when 'studio' then 1000 else 5 end,
    case p_plan when 'creator' then 30 when 'studio' then 120 else 6 end,
    case p_plan when 'creator' then 15 when 'studio' then 60 else 3 end;
$$;
revoke all on function private.plan_entitlements(text) from public, anon;
grant execute on function private.plan_entitlements(text) to authenticated, service_role;

-- A paid plan grants access only when the mirrored subscription is active
-- (or within a past_due grace period, or until the end of a cancelled period).
create or replace function private.effective_plan(
  p_plan text,
  p_status text,
  p_cancel_at_next_billing_date boolean,
  p_access_until timestamptz
)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_status in ('active', 'past_due') then coalesce(p_plan, 'free')
    when p_status = 'cancelled'
         and p_cancel_at_next_billing_date
         and p_access_until is not null
         and p_access_until > now()
      then coalesce(p_plan, 'free')
    else 'free'
  end;
$$;
revoke all on function private.effective_plan(text, text, boolean, timestamptz)
  from public, anon;
grant execute on function private.effective_plan(text, text, boolean, timestamptz)
  to authenticated, service_role;

-- Shared entitlement snapshot. SECURITY INVOKER: when called from
-- public.get_my_entitlements() the caller's RLS still applies.
create or replace function private.entitlements_for_user(p_user_id uuid)
returns table (
  user_id uuid,
  plan text,
  cloud_ai_limit integer,
  voiceover_limit integer,
  cloud_ai_used integer,
  voiceover_used integer,
  cloud_ai_burst integer,
  voiceover_burst integer,
  period_start date,
  period_end date
)
language sql
stable
security invoker
set search_path = ''
as $$
  with period as (
    select (now() at time zone 'UTC')::date
           - ((extract(day from (now() at time zone 'UTC')::date) - 1)::int) as start_date
  ),
  own_sub as (
    select s.plan, s.status, s.cancel_at_next_billing_date, s.access_until
    from public.subscriptions s
    where s.user_id = p_user_id
  ),
  effective as (
    select coalesce(
      (select private.effective_plan(
         own_sub.plan, own_sub.status,
         own_sub.cancel_at_next_billing_date, own_sub.access_until
       ) from own_sub),
      'free'
    ) as plan
  ),
  limits as (
    select e.*, l.*
    from effective e
    cross join private.plan_entitlements(e.plan) l
  ),
  used as (
    select
      coalesce(sum(c.count) filter (where c.feature = 'cloud_ai'), 0)::int as cloud_ai_used,
      coalesce(sum(c.count) filter (where c.feature = 'voiceover'), 0)::int as voiceover_used
    from public.usage_counters c, period
    where c.user_id = p_user_id and c.period_start = period.start_date
  )
  select
    p_user_id,
    limits.plan,
    limits.cloud_ai_limit,
    limits.voiceover_limit,
    used.cloud_ai_used,
    used.voiceover_used,
    limits.cloud_ai_burst,
    limits.voiceover_burst,
    period.start_date,
    (period.start_date + interval '1 month' - interval '1 day')::date
  from period, limits, used;
$$;
revoke all on function private.entitlements_for_user(uuid) from public, anon;
grant execute on function private.entitlements_for_user(uuid) to authenticated, service_role;

-- Read-only entitlements for the signed-in user. Never accepts a user ID.
create or replace function public.get_my_entitlements()
returns table (
  user_id uuid,
  plan text,
  cloud_ai_limit integer,
  voiceover_limit integer,
  cloud_ai_used integer,
  voiceover_used integer,
  cloud_ai_burst integer,
  voiceover_burst integer,
  period_start date,
  period_end date
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.entitlements_for_user((select auth.uid()));
$$;
revoke all on function public.get_my_entitlements() from public, anon;
grant execute on function public.get_my_entitlements() to authenticated;

-- Shared snapshot used by check_quota and consume_quota.
create or replace function private.quota_snapshot(p_user_id uuid, p_feature text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_plan text;
  v_limit integer;
  v_burst integer;
  v_period_start date;
  v_period_end date;
  v_used integer;
begin
  if p_feature not in ('cloud_ai', 'voiceover') then
    raise exception 'Unknown feature: %', p_feature using errcode = '22023';
  end if;

  v_period_start := (now() at time zone 'UTC')::date
    - ((extract(day from (now() at time zone 'UTC')::date) - 1)::int);
  v_period_end := (v_period_start + interval '1 month' - interval '1 day')::date;

  select private.effective_plan(
    s.plan, s.status, s.cancel_at_next_billing_date, s.access_until
  ) into v_plan
  from public.subscriptions s
  where s.user_id = p_user_id;

  v_plan := coalesce(v_plan, 'free');

  if p_feature = 'voiceover' then
    select l.voiceover_limit, l.voiceover_burst
    into v_limit, v_burst
    from private.plan_entitlements(v_plan) l;
  else
    select l.cloud_ai_limit, l.cloud_ai_burst
    into v_limit, v_burst
    from private.plan_entitlements(v_plan) l;
  end if;

  select coalesce(c.count, 0) into v_used
  from public.usage_counters c
  where c.user_id = p_user_id
    and c.period_start = v_period_start
    and c.feature = p_feature;

  return jsonb_build_object(
    'feature', p_feature,
    'plan', v_plan,
    'limit', v_limit,
    'used', coalesce(v_used, 0),
    'remaining', greatest(v_limit - coalesce(v_used, 0), 0),
    'burst_limit', v_burst,
    'period_start', v_period_start,
    'period_end', v_period_end,
    'reset_at', (v_period_end + 1)::timestamptz
  );
end;
$$;

-- Check-only: no counter change.
create or replace function private.check_quota(p_user_id uuid, p_feature text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_snapshot jsonb;
  v_allowed boolean;
begin
  v_snapshot := private.quota_snapshot(p_user_id, p_feature);
  v_allowed := (v_snapshot->>'used')::int < (v_snapshot->>'limit')::int;
  return v_snapshot || jsonb_build_object(
    'allowed', v_allowed,
    'error', case when v_allowed then null else
      case p_feature
        when 'cloud_ai' then 'Cloud AI monthly limit reached for the ' || (v_snapshot->>'plan') || ' plan.'
        else 'Voiceover monthly limit reached for the ' || (v_snapshot->>'plan') || ' plan.'
      end
    end
  );
end;
$$;
revoke all on function private.check_quota(uuid, text) from public, anon, authenticated;
grant execute on function private.check_quota(uuid, text) to service_role;

-- Atomic usage check and increment. Serialized per user + feature + period.
create or replace function private.consume_quota(
  p_user_id uuid,
  p_feature text,
  p_amount integer default 1
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_snapshot jsonb;
  v_used integer;
  v_limit integer;
  v_period_start date;
  v_new_count integer;
  v_allowed boolean;
begin
  if p_amount is null or p_amount < 1 or p_amount > 1000 then
    raise exception 'Amount must be between 1 and 1000' using errcode = '22023';
  end if;

  v_snapshot := private.quota_snapshot(p_user_id, p_feature);
  v_used := (v_snapshot->>'used')::int;
  v_limit := (v_snapshot->>'limit')::int;
  v_period_start := (v_snapshot->>'period_start')::date;

  perform pg_advisory_xact_lock(
    hashtext(p_user_id::text || ':' || p_feature || ':' || v_period_start::text)
  );

  insert into public.usage_counters (user_id, period_start, feature, count)
  values (p_user_id, v_period_start, p_feature, 0)
  on conflict (user_id, period_start, feature) do nothing;

  update public.usage_counters c
     set count = c.count + p_amount
   where c.user_id = p_user_id
     and c.period_start = v_period_start
     and c.feature = p_feature
     and c.count + p_amount <= v_limit
  returning c.count into v_new_count;

  v_allowed := v_new_count is not null;
  if not v_allowed then
    -- Refresh the snapshot so remaining reflects any concurrent consumption.
    v_snapshot := private.quota_snapshot(p_user_id, p_feature);
  else
    v_snapshot := v_snapshot || jsonb_build_object(
      'used', v_new_count,
      'remaining', greatest(v_limit - v_new_count, 0)
    );
  end if;

  return v_snapshot || jsonb_build_object(
    'allowed', v_allowed,
    'amount', p_amount,
    'error', case when v_allowed then null else
      case p_feature
        when 'cloud_ai' then 'Cloud AI monthly limit reached for the ' || (v_snapshot->>'plan') || ' plan.'
        else 'Voiceover monthly limit reached for the ' || (v_snapshot->>'plan') || ' plan.'
      end
    end
  );
end;
$$;
revoke all on function private.consume_quota(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function private.consume_quota(uuid, text, integer) to service_role;

-- Sliding-window burst limiter for AI and voiceover calls.
create or replace function private.check_rate_limit(
  p_user_id uuid,
  p_feature text,
  p_max_requests integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cutoff timestamptz := now() - make_interval(secs => p_window_seconds);
  v_hits integer;
  v_oldest timestamptz;
  v_allowed boolean;
begin
  if p_feature not in ('cloud_ai', 'voiceover') then
    raise exception 'Unknown feature: %', p_feature using errcode = '22023';
  end if;
  if p_max_requests < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit window' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text || ':rl:' || p_feature));

  delete from private.rate_limit_hits
   where user_id = p_user_id and feature = p_feature and hit_at < v_cutoff;

  select count(*)::int, min(hit_at) into v_hits, v_oldest
  from private.rate_limit_hits
  where user_id = p_user_id and feature = p_feature;

  v_allowed := v_hits < p_max_requests;
  if v_allowed then
    insert into private.rate_limit_hits (user_id, feature) values (p_user_id, p_feature);
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'feature', p_feature,
    'limit', p_max_requests,
    'window_seconds', p_window_seconds,
    'used', case when v_allowed then v_hits + 1 else v_hits end,
    'retry_after_seconds', case
      when v_allowed or v_oldest is null then 0
      else greatest(ceil(extract(epoch from (v_oldest + make_interval(secs => p_window_seconds) - now())))::int, 1)
    end,
    'error', case when v_allowed then null else
      case p_feature
        when 'cloud_ai' then 'Too many Cloud AI requests. Please wait a moment and try again.'
        else 'Too many Voiceover requests. Please wait a moment and try again.'
      end
    end
  );
end;
$$;
revoke all on function private.check_rate_limit(uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function private.check_rate_limit(uuid, text, integer, integer)
  to service_role;

-- Apply one verified Dodo webhook: claim its ID and mutate subscription state
-- in the SAME transaction. A replay finds the existing claim and changes
-- nothing. Stale (out-of-order) subscription events are logged but ignored.
create or replace function private.apply_billing_event(
  p_webhook_id text,
  p_event_type text,
  p_event_timestamp timestamptz,
  p_payload jsonb,
  p_metadata_user_id uuid,
  p_dodo_customer_id text,
  p_dodo_subscription_id text,
  p_product_id text,
  p_plan text,
  p_canonical_status text,
  p_next_billing_date timestamptz,
  p_current_period_start timestamptz,
  p_current_period_end timestamptz,
  p_cancel_at_next_billing_date boolean,
  p_applies_subscription boolean
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_claim text;
  v_user_id uuid;
  v_owner_id uuid;
  v_existing_customer text;
  v_existing_event_at timestamptz;
  v_existing_sub_id text;
  v_access_until timestamptz;
  v_effective_plan text;
begin
  if p_plan is not null and p_plan not in ('free', 'creator', 'studio') then
    raise exception 'Invalid plan: %', p_plan using errcode = '22023';
  end if;
  if p_canonical_status is not null and p_canonical_status not in
     ('none', 'active', 'past_due', 'on_hold', 'paused', 'cancelled', 'expired', 'failed') then
    raise exception 'Invalid subscription status: %', p_canonical_status using errcode = '22023';
  end if;

  insert into public.billing_events
    (webhook_id, event_type, event_timestamp, payload)
  values
    (p_webhook_id, p_event_type, p_event_timestamp, p_payload)
  on conflict (webhook_id) do nothing
  returning webhook_id into v_claim;

  if v_claim is null then
    return jsonb_build_object('status', 'duplicate', 'webhook_id', p_webhook_id);
  end if;

  -- Resolve the user strictly from server-verified event data:
  -- metadata.app_user_id written by create-checkout, or our stored mapping
  -- from Dodo customer ID. Never from a client request body.
  if p_dodo_customer_id is not null then
    select id into v_owner_id
    from public.profiles where dodo_customer_id = p_dodo_customer_id;
  end if;

  if p_metadata_user_id is not null then
    v_user_id := p_metadata_user_id;
    if v_owner_id is not null and v_owner_id <> v_user_id then
      raise exception 'Dodo customer belongs to another app user'
        using errcode = '42501';
    end if;
    select dodo_customer_id into v_existing_customer
    from public.profiles where id = v_user_id;
    if v_existing_customer is not null and p_dodo_customer_id is not null
       and v_existing_customer <> p_dodo_customer_id then
      raise exception 'Dodo customer does not belong to this app user'
        using errcode = '42501';
    end if;
  else
    v_user_id := v_owner_id;
  end if;

  if v_user_id is not null then
    update public.billing_events
       set user_id = v_user_id
     where webhook_id = p_webhook_id;

    if p_dodo_customer_id is not null then
      update public.profiles p
         set dodo_customer_id = p_dodo_customer_id
       where p.id = v_user_id
         and p.dodo_customer_id is null;
    end if;
  end if;

  if not p_applies_subscription
     or v_user_id is null
     or p_dodo_subscription_id is null
     or p_canonical_status is null then
    return jsonb_build_object('status', 'logged', 'user_id', v_user_id);
  end if;

  select last_event_at, dodo_subscription_id
    into v_existing_event_at, v_existing_sub_id
  from public.subscriptions
  where user_id = v_user_id;

  -- Ignore events older than the last applied event for this user.
  if v_existing_event_at is not null
     and p_event_timestamp is not null
     and p_event_timestamp < v_existing_event_at then
    return jsonb_build_object('status', 'ignored_stale', 'user_id', v_user_id);
  end if;

  -- Default cancellation keeps access until the paid period ends.
  v_access_until := case
    when p_canonical_status = 'cancelled'
         and coalesce(p_cancel_at_next_billing_date, false)
         and p_next_billing_date is not null
      then p_next_billing_date
    else null
  end;

  insert into public.subscriptions (
    user_id, dodo_subscription_id, dodo_customer_id, product_id, plan, status,
    cancel_at_next_billing_date, access_until, next_billing_date,
    current_period_start, current_period_end, last_event_at, last_webhook_id,
    raw_payload
  ) values (
    v_user_id, p_dodo_subscription_id, p_dodo_customer_id, p_product_id,
    coalesce(p_plan, 'free'), p_canonical_status,
    coalesce(p_cancel_at_next_billing_date, false), v_access_until,
    p_next_billing_date, p_current_period_start, p_current_period_end,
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
    next_billing_date = excluded.next_billing_date,
    current_period_start = excluded.current_period_start,
    current_period_end = excluded.current_period_end,
    last_event_at = excluded.last_event_at,
    last_webhook_id = excluded.last_webhook_id,
    raw_payload = excluded.raw_payload;

  select private.effective_plan(
    coalesce(p_plan, 'free'), p_canonical_status,
    coalesce(p_cancel_at_next_billing_date, false), v_access_until
  ) into v_effective_plan;

  return jsonb_build_object(
    'status', 'applied',
    'user_id', v_user_id,
    'plan', coalesce(p_plan, 'free'),
    'effective_plan', v_effective_plan,
    'subscription_status', p_canonical_status
  );
end;
$$;
revoke all on function private.apply_billing_event(
  text, text, timestamptz, jsonb, uuid, text, text, text, text, text,
  timestamptz, timestamptz, timestamptz, boolean, boolean
) from public, anon, authenticated;
grant execute on function private.apply_billing_event(
  text, text, timestamptz, jsonb, uuid, text, text, text, text, text,
  timestamptz, timestamptz, timestamptz, boolean, boolean
) to service_role;
