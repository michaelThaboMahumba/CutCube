import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addUser, asBillingRole, createSchemaDb, resetRole } from './db.ts';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

async function rpc<T = Record<string, unknown>>(
  db: PGlite,
  fn: string,
  args: unknown[],
): Promise<T> {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(', ');
  const res = await db.query<{ r: T }>(`select private.${fn}(${placeholders}) as r`, args);
  return res.rows[0].r;
}

async function query<T = Record<string, unknown>>(db: PGlite, sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}

const reserve = (
  db: PGlite,
  account: string,
  requestId: string,
  service: string,
  qty: number,
  extra: unknown[] = [],
) =>
  rpc(db, 'reserve_usage', [
    account,
    requestId,
    `reserve:${requestId}`,
    null,
    service,
    qty,
    'openai',
    'model-1',
    null,
    null,
    ...extra,
  ]);

const settle = (
  db: PGlite,
  account: string,
  requestId: string,
  qty: number,
  cost = 0.01,
  extra: unknown[] = [],
) =>
  rpc(db, 'settle_usage', [
    account,
    requestId,
    `settle:${requestId}`,
    qty,
    cost,
    'openai',
    'model-1',
    null,
    null,
    null,
    ...extra,
  ]);

const enableOverage = async (db: PGlite, account: string, service: string) => {
  await resetRole(db);
  await db.query(
    `update private.plan_service_entitlements set overage_to_zen = true
      where plan = 'go' and service = $1`,
    [service],
  );
  await db.query(
    `insert into private.account_overage_settings (account_id, service, enabled)
     values ($1, $2, true) on conflict (account_id, service) do update set enabled = true`,
    [account, service],
  );
  await asBillingRole(db);
};

const topup = (
  db: PGlite,
  account: string,
  customerId: string,
  webhookId: string,
  paymentId: string,
  overrides?: {
    product?: string;
    amount?: number;
    currency?: string;
    event?: string;
  },
) =>
  rpc(db, 'apply_zen_topup', [
    webhookId,
    overrides?.event ?? 'payment.succeeded',
    new Date().toISOString(),
    { type: 'payment.succeeded' },
    account,
    customerId,
    paymentId,
    overrides?.product ?? 'pdt_zen_500',
    overrides?.amount ?? 500,
    overrides?.currency ?? 'USD',
    `zen_topup:${paymentId}`,
  ]);

describe('CutCube authoritative billing engine', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createSchemaDb();
  }, 120_000);

  afterAll(async () => {
    await resetRole(db);
    await db.close();
  });

  beforeEach(async () => {
    await resetRole(db);
    await db.exec(`
      truncate table auth.users, public.subscriptions, public.billing_events,
        private.usage_ledger, private.zen_ledger, private.payment_receipts,
        private.usage_reservations, private.idempotency_records,
        private.usage_settlement_state, private.project_usage_rollup,
        private.outbox_events, private.rate_limit_hits, private.account_period_usage,
        private.billing_periods, private.zen_accounts, private.account_state,
        private.account_locks, private.plan_allowances, private.customer_service_rates,
        private.provider_costs, private.zen_topup_products, private.product_plan_map,
        private.account_overage_settings cascade;
      update private.plan_service_entitlements set overage_to_zen = false;
    `);
    await addUser(db, USER_A, { email: 'a@example.com', anonymous: false });
    await addUser(db, USER_B, { anonymous: true });
    // Commercial config is seeded by migrations/admin role, never cutcube_billing.
    await db.exec(`
      insert into private.product_plan_map values ('pdt_go_monthly', 'go', true), ('pdt_pro_monthly', 'pro', true);
      insert into private.plan_allowances (plan, service, unit, allowance_quantity) values
        ('go', 'transcription', 'seconds', 600),
        ('go', 'voiceover', 'characters', 1000),
        ('go', 'script_generation', 'generations', 5),
        ('pro', 'transcription', 'seconds', 1200),
        ('pro', 'voiceover', 'characters', 2000),
        ('pro', 'script_generation', 'generations', 10);
      insert into private.customer_service_rates
        (plan, service, unit, zen_credits_per_unit, currency, effective_from)
      values
        ('zen', 'transcription', 'seconds', 0.1, 'USD', now() - interval '1 day'),
        ('zen', 'voiceover', 'characters', 0.01, 'USD', now() - interval '1 day'),
        ('zen', 'script_generation', 'generations', 5, 'USD', now() - interval '1 day');
      insert into private.zen_topup_products values
        ('pdt_zen_500', 500, 'USD', 5000, true), ('pdt_zen_inactive', 500, 'USD', 5000, false);
      insert into private.provider_costs (provider, model, unit, currency, cost_per_unit, source, effective_from)
        values ('openai', 'model-1', 'seconds', 'USD', 0.001, 'invoice', now() - interval '1 day');
      insert into public.subscriptions (user_id, plan, status, current_period_start, next_billing_date)
        values ('${USER_A}', 'go', 'active', date_trunc('month', now()), date_trunc('month', now()) + interval '1 month');
    `);
    await asBillingRole(db);
  });

  it('reserves allowance first and enforces the remaining allowance', async () => {
    const r1 = await reserve(
      db,
      USER_A,
      '10000000-0000-4000-8000-000000000001',
      'transcription',
      600,
    );
    expect(r1).toMatchObject({
      allowed: true,
      billing_allocation: 'allowance',
      reserved_allowance_quantity: 600,
    });
    const r2 = await reserve(
      db,
      USER_A,
      '10000000-0000-4000-8000-000000000002',
      'transcription',
      1,
    );
    expect(r2).toMatchObject({ allowed: false, code: 'USAGE_LIMIT_REACHED', http_status: 402 });
    const summary = await rpc(db, 'get_usage_summary', [USER_A]);
    expect(summary.subscription.plan).toBe('go');
    expect(summary.services.find((s: { service: string }) => s.service === 'transcription'))
      .toMatchObject({ reserved: 600, available: 0 });
  });

  it('settles mixed allowance + Zen deterministically and releases unused Zen', async () => {
    const top = await topup(db, USER_A, 'cus_a', 'msg_topup_a', 'pay_a');
    expect(top).toMatchObject({ status: 'applied', zen_credits_issued: 5000 });
    await enableOverage(db, USER_A, 'transcription');

    const req = '10000000-0000-4000-8000-000000000003';
    const res = await reserve(db, USER_A, req, 'transcription', 900);
    expect(res).toMatchObject({
      allowed: true,
      billing_allocation: 'mixed',
      reserved_allowance_quantity: 600,
      reserved_zen_quantity: 300,
      reserved_zen_credits: 30,
    });
    const settled = await settle(db, USER_A, req, 750, 0.02);
    expect(settled).toMatchObject({
      allowed: true,
      code: 'SETTLED',
      charge_source: 'mixed',
      actual_quantity: 750,
      actual_allowance_quantity: 600,
      actual_zen_quantity: 150,
      actual_zen_credits: 15,
      unused_allowance_quantity: 0,
      unused_zen_credits: 15,
      capped_at_reservation: false,
    });
    const zen = (await query<{ balance_credits: string; reserved_credits: string }>(
      db,
      'select balance_credits, reserved_credits from private.zen_accounts where account_id = $1',
      [USER_A],
    ))[0];
    expect(Number(zen.balance_credits)).toBe(4985);
    expect(Number(zen.reserved_credits)).toBe(0);
    expect(await rpc(db, 'reconcile_zen_balance', [USER_A])).toMatchObject({ discrepancies: 0 });
  });

  it('handles zero usage and partial settlement by releasing all unused holds', async () => {
    const req = '10000000-0000-4000-8000-000000000004';
    await reserve(db, USER_A, req, 'voiceover', 500);
    const zero = await settle(db, USER_A, req, 0, 0);
    expect(zero).toMatchObject({
      code: 'RELEASED',
      actual_quantity: 0,
      unused_allowance_quantity: 500,
    });
    expect(
      (await query(db, `select * from private.usage_ledger where entry_type='settlement'`)).length,
    ).toBe(0);
    expect(
      (await query<{ reserved_allowance_quantity: string }>(
        db,
        'select reserved_allowance_quantity from private.account_period_usage',
      ))[0].reserved_allowance_quantity,
    ).toBe('0.000000');
  });

  it('returns stored receipt on idempotent replay and rejects conflicting fingerprints', async () => {
    const req = '10000000-0000-4000-8000-000000000005';
    const first = await reserve(db, USER_A, req, 'voiceover', 200);
    const replay = await reserve(db, USER_A, req, 'voiceover', 200);
    expect(replay).toEqual(first);
    expect((await query(db, 'select * from private.usage_reservations')).length).toBe(1);
    await expect(reserve(db, USER_A, req, 'voiceover', 300))
      .rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const s1 = await settle(db, USER_A, req, 100, 0.01);
    expect(await settle(db, USER_A, req, 100, 0.01)).toEqual(s1);
    await expect(settle(db, USER_A, req, 120, 0.01))
      .rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
  });

  it('bounds partial and full reversals without modifying the original ledger entry', async () => {
    await topup(db, USER_A, 'cus_a', 'msg_topup_a', 'pay_a');
    await enableOverage(db, USER_A, 'transcription');
    const req = '10000000-0000-4000-8000-000000000006';
    await reserve(db, USER_A, req, 'transcription', 900);
    const settled = await settle(db, USER_A, req, 900, 0.02);
    const entryId = settled.ledger_entry_id;

    const partial = await rpc(db, 'reverse_usage', [
      USER_A,
      entryId,
      'rev:half',
      0.5,
      'bad output',
    ]);
    expect(partial).toMatchObject({
      allowed: true,
      restored_allowance_quantity: 300,
      restored_zen_credits: 15,
    });
    const full = await rpc(db, 'reverse_usage', [USER_A, entryId, 'rev:rest', 1, 'bad output']);
    expect(full).toMatchObject({
      allowed: true,
      restored_allowance_quantity: 300,
      restored_zen_credits: 15,
    });

    const original = (await query<{ quantity: string; zen_credits_deducted: string }>(
      db,
      'select quantity, zen_credits_deducted from private.usage_ledger where id = $1',
      [entryId],
    ))[0];
    expect(original).toEqual({ quantity: '900.000000', zen_credits_deducted: '30.000000' });
    await expect(rpc(db, 'reverse_usage', [USER_A, entryId, 'rev:extra', 0.1, 'over']))
      .rejects.toThrow(/REVERSAL_EXCEEDS_SETTLEMENT/);
    expect(await rpc(db, 'reconcile_zen_balance', [USER_A])).toMatchObject({ discrepancies: 0 });
  });

  it('records provider-cost adjustments without changing customer charges', async () => {
    const req = '10000000-0000-4000-8000-000000000007';
    await reserve(db, USER_A, req, 'voiceover', 100);
    const settled = await settle(db, USER_A, req, 100, 0.05);
    const costRecordId = (await query<{ id: number }>(
      db,
      'select id from private.provider_costs limit 1',
    ))[0].id;
    const adj = await rpc(db, 'record_provider_cost', [
      USER_A,
      settled.ledger_entry_id,
      'cost:1',
      costRecordId,
      0.03,
    ]);
    expect(adj).toMatchObject({
      allowed: true,
      delta_usd: 0.03,
      aggregated_provider_cost_adjustment_usd: 0.03,
    });
    const settlement =
      (await query<{ zen_credits_deducted: string; attributed_money_minor_units: number }>(
        db,
        `select zen_credits_deducted, attributed_money_minor_units from private.usage_ledger
            where entry_type='settlement'`,
      ))[0];
    expect(settlement).toEqual({
      zen_credits_deducted: '0.000000',
      attributed_money_minor_units: 0,
    });
    expect(
      (await query(
        db,
        `select * from private.usage_ledger where entry_type='provider_cost_adjustment'`,
      )).length,
    ).toBe(1);
  });

  it('allows a Zen-only account to use credits without a subscription', async () => {
    await topup(db, USER_B, 'cus_b', 'msg_topup_b', 'pay_b');
    const req = '10000000-0000-4000-8000-000000000008';
    const r = await reserve(db, USER_B, req, 'voiceover', 1000);
    expect(r).toMatchObject({
      allowed: true,
      billing_allocation: 'monetary',
      reserved_zen_credits: 10,
    });
    const s = await settle(db, USER_B, req, 400, 0.01);
    expect(s).toMatchObject({
      allowed: true,
      charge_source: 'zen',
      actual_zen_credits: 4,
      unused_zen_credits: 6,
    });
    expect((await rpc(db, 'get_usage_summary', [USER_B])).subscription.plan).toBe('none');
  });

  it('requires both SQL flags for Go/Pro overage and does not authorize silent Zen spend', async () => {
    await topup(db, USER_A, 'cus_a', 'msg_topup_a', 'pay_a');
    const req = '10000000-0000-4000-8000-000000000009';
    const denied = await reserve(db, USER_A, req, 'transcription', 700);
    expect(denied).toMatchObject({
      allowed: false,
      code: 'OVERAGE_NOT_AUTHORIZED',
      http_status: 402,
    });
    await resetRole(db);
    await db.query(
      `update private.plan_service_entitlements set overage_to_zen = true where plan='go' and service='transcription'`,
    );
    await asBillingRole(db);
    const stillDenied = await reserve(db, USER_A, req, 'transcription', 700);
    expect(stillDenied.code).toBe('OVERAGE_NOT_AUTHORIZED');
    await resetRole(db);
    await db.query(
      `insert into private.account_overage_settings (account_id, service, enabled) values ($1, 'transcription', true)`,
      [USER_A],
    );
    await asBillingRole(db);
    const allowed = await reserve(db, USER_A, req, 'transcription', 700);
    expect(allowed).toMatchObject({
      allowed: true,
      billing_allocation: 'mixed',
      reserved_zen_credits: 10,
    });
  });

  it('caps settlement at the authorized reservation and emits an internal overage event', async () => {
    await topup(db, USER_A, 'cus_a', 'msg_topup_a', 'pay_a');
    await enableOverage(db, USER_A, 'transcription');
    const req = '10000000-0000-4000-8000-000000000010';
    await reserve(db, USER_A, req, 'transcription', 300);
    const s = await settle(db, USER_A, req, 500, 0.25);
    expect(s).toMatchObject({ actual_quantity: 300, capped_at_reservation: true });
    expect(
      (await query(
        db,
        `select * from private.outbox_events where event_type='billing.reservation_exceeded'`,
      )).length,
    ).toBe(1);
  });

  it('rejects settlement without provider usage metadata', async () => {
    const req = '10000000-0000-4000-8000-000000000011';
    await reserve(db, USER_A, req, 'voiceover', 100);
    const s = await rpc(db, 'settle_usage', [
      USER_A,
      req,
      `settle:${req}`,
      null,
      0.01,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(s).toMatchObject({ allowed: false, code: 'MISSING_PROVIDER_USAGE', http_status: 422 });
    expect(
      (await query<{ status: string }>(
        db,
        'select status from private.usage_reservations where request_id = $1',
        [req],
      ))[0].status,
    ).toBe('reserved');
  });

  it('enforces burst limits inside reserve_usage', async () => {
    await topup(db, USER_B, 'cus_b', 'msg_topup_b', 'pay_b');
    for (let i = 1; i <= 3; i++) {
      const r = await reserve(
        db,
        USER_B,
        `10000000-0000-4000-8000-0000000000${String(20 + i)}`,
        'transcription',
        10,
      );
      expect(r.allowed).toBe(true);
    }
    const blocked = await reserve(
      db,
      USER_B,
      '10000000-0000-4000-8000-000000000099',
      'transcription',
      10,
    );
    expect(blocked).toMatchObject({ allowed: false, code: 'RATE_LIMITED', http_status: 429 });
  });

  it('validates Zen top-ups strictly against SQL product config', async () => {
    expect((await topup(db, USER_B, 'cus_b', 'msg_amt', 'pay_amt', { amount: 499 })).code)
      .toBe('PAYMENT_AMOUNT_MISMATCH');
    expect((await topup(db, USER_B, 'cus_b', 'msg_cur', 'pay_cur', { currency: 'EUR' })).code)
      .toBe('PAYMENT_AMOUNT_MISMATCH');
    expect(
      (await topup(db, USER_B, 'cus_b', 'msg_inactive', 'pay_inactive', {
        product: 'pdt_zen_inactive',
      })).code,
    )
      .toBe('INACTIVE_TOPUP_PRODUCT');
    expect(
      (await topup(db, USER_B, 'cus_b', 'msg_wrong', 'pay_wrong', { event: 'payment.failed' }))
        .status,
    )
      .toBe('logged');
    const first = await topup(db, USER_B, 'cus_b', 'msg_dup', 'pay_dup');
    expect(first.status).toBe('applied');
    expect((await topup(db, USER_B, 'cus_b', 'msg_dup', 'pay_dup')).status).toBe('duplicate');
    expect((await query(db, 'select * from private.payment_receipts')).length).toBe(1);
    await expect(topup(db, USER_A, 'cus_b', 'msg_owner', 'pay_owner'))
      .rejects.toThrow(/PAYMENT_OWNERSHIP_MISMATCH/);
  });

  it('handles subscription lifecycle and out-of-order events without touching Zen', async () => {
    const zenBefore =
      (await topup(db, USER_A, 'cus_a', 'msg_topup_a', 'pay_a')).zen.available_credits;
    const t1 = '2026-12-25T10:00:00Z';
    const t2 = '2026-12-25T11:00:00Z';
    const payload = (type: string, product_id: string, status: string) =>
      ({ type, data: { product_id, status, subscription_id: 'sub_a' } }) as Record<string, unknown>;

    const active = await rpc(db, 'apply_billing_event', [
      'msg_sub_1',
      'subscription.active',
      t1,
      payload('subscription.active', 'pdt_pro_monthly', 'active'),
      USER_A,
      'cus_a',
      'sub_a',
      'pdt_pro_monthly',
      'active',
      '2026-12-26T00:00:00Z',
      '2026-12-25T00:00:00Z',
      '2026-12-26T00:00:00Z',
      null,
      false,
    ]);
    expect(active).toMatchObject({ status: 'applied', plan: 'pro', subscription_status: 'active' });
    expect((await rpc(db, 'get_usage_summary', [USER_A])).zen.available_credits).toBe(zenBefore);

    const stale = await rpc(db, 'apply_billing_event', [
      'msg_sub_0',
      'subscription.paused',
      '2026-12-25T09:00:00Z',
      payload('subscription.paused', 'pdt_pro_monthly', 'paused'),
      USER_A,
      'cus_a',
      'sub_a',
      'pdt_pro_monthly',
      'paused',
      null,
      null,
      null,
      null,
      false,
    ]);
    expect(stale.status).toBe('ignored_stale');

    const replay = await rpc(db, 'apply_billing_event', [
      'msg_sub_1',
      'subscription.active',
      t1,
      payload('subscription.active', 'pdt_pro_monthly', 'active'),
      USER_A,
      'cus_a',
      'sub_a',
      'pdt_pro_monthly',
      'active',
      '2026-12-26T00:00:00Z',
      '2026-12-25T00:00:00Z',
      '2026-12-26T00:00:00Z',
      null,
      false,
    ]);
    expect(replay.status).toBe('duplicate');

    const graceEnd = new Date(Date.now() + 86400_000).toISOString();
    const nextBill = new Date(Date.now() + 2 * 86400_000).toISOString();
    const pastDue = await rpc(db, 'apply_billing_event', [
      'msg_sub_2',
      'subscription.past_due',
      t2,
      payload('subscription.past_due', 'pdt_pro_monthly', 'past_due'),
      USER_A,
      'cus_a',
      'sub_a',
      'pdt_pro_monthly',
      'past_due',
      nextBill,
      '2026-12-25T00:00:00Z',
      nextBill,
      graceEnd,
      false,
    ]);
    expect(pastDue.subscription_status).toBe('past_due');
    expect((await rpc(db, 'get_usage_summary', [USER_A])).subscription.entitled).toBe(true);
    expect((await rpc(db, 'get_usage_summary', [USER_A])).zen.available_credits).toBe(zenBefore);
  });

  it('expires stale reservations against their original period', async () => {
    await topup(db, USER_B, 'cus_b', 'msg_topup_b', 'pay_b');
    const req = '10000000-0000-4000-8000-000000000030';
    await reserve(db, USER_B, req, 'voiceover', 100);
    await db.query(
      `update private.usage_reservations set expires_at = now() - interval '1 minute' where request_id = $1`,
      [req],
    );
    const count = await rpc(db, 'expire_stale_reservations', [10]);
    expect(count).toBe(1);
    expect((await rpc(db, 'get_usage_summary', [USER_B])).zen.reserved_credits).toBe(0);
    expect(await rpc(db, 'reconcile_zen_balance', [USER_B])).toMatchObject({ discrepancies: 0 });
  });

  it('detects seeded wallet discrepancies in reconciliation', async () => {
    await topup(db, USER_B, 'cus_b', 'msg_topup_b', 'pay_b');
    await resetRole(db);
    await db.query(
      `update private.zen_accounts set balance_credits = balance_credits + 1 where account_id = $1`,
      [USER_B],
    );
    await asBillingRole(db);
    expect(await rpc(db, 'reconcile_zen_balance', [USER_B])).toMatchObject({ discrepancies: 1 });
  });
});
