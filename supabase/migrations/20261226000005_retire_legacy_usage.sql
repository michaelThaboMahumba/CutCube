-- CutCube billing engine: retire the legacy single-counter usage/quota engine
-- after cutover to reservations, ledgers and the Zen wallet.
--
-- Rollback:
--   Restore the dropped functions and public.usage_counters from
--   20261225120000_initial_schema.sql and 20261225120100_billing_and_usage.sql,
--   and restore legacy rows from private.usage_ledger as appropriate.

drop function if exists private.consume_quota(uuid, text, integer);
drop function if exists private.check_quota(uuid, text);
drop function if exists private.quota_snapshot(uuid, text);
drop function if exists private.check_rate_limit(uuid, text, integer, integer);
drop function if exists private.entitlements_for_user(uuid);
drop function if exists private.effective_plan(text, text, boolean, timestamptz);
drop function if exists private.plan_entitlements(text);
drop function if exists public.get_my_entitlements();

drop table if exists public.usage_counters cascade;

alter table private.rate_limit_hits
  drop column if exists user_id,
  drop column if exists feature;
