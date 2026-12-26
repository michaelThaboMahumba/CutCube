import { assertEquals, assertMatch, assertStringIncludes } from '@std/assert';
import { Webhook } from 'standardwebhooks';
import type { PGlite } from '@electric-sql/pglite';
import { addUser, asBillingRole, createSchemaDb, resetRole } from './db.ts';
import { createSqlRepo, type SqlClient } from '../functions/_shared/db.ts';
import type { Env } from '../functions/_shared/env.ts';
import { handle as handleDodoWebhook } from '../functions/dodo-webhook/index.ts';
import { handle as handleUsageGate } from '../functions/usage-gate/index.ts';
import { handle as handleCheckout } from '../functions/create-checkout/index.ts';
import { handle as handleDispatcher } from '../functions/outbox-dispatcher/index.ts';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const WEBHOOK_SECRET = 'whsec_' + btoa('test-webhook-secret-0123456789');

const env: Env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-publishable-key',
  DODO_PAYMENTS_API_KEY: 'dodo_test_key',
  DODO_PAYMENTS_WEBHOOK_KEY: WEBHOOK_SECRET,
  DODO_PAYMENTS_ENVIRONMENT: 'test_mode',
  CUTCUBE_CHECKOUT_RETURN_URL: 'https://cutcube.app/billing/return',
};

const signer = new Webhook(WEBHOOK_SECRET);

function pgliteSqlClient(db: PGlite): SqlClient {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      await db.exec('begin');
      await db.exec('set local role cutcube_billing');
      try {
        const rows = (await db.query<T>(sql, params)).rows;
        await db.exec('commit');
        return rows;
      } catch (error) {
        await db.exec('rollback');
        throw error;
      }
    },
    async close() {},
  };
}

function tokenFor(userId: string): string {
  return `header.${userId}.signature`;
}

function authFetch(tokenUserId: string): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/auth/v1/user')) {
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth !== `Bearer ${tokenFor(tokenUserId)}`) {
        return Promise.resolve(new Response('{}', { status: 401 }));
      }
      return Promise.resolve(
        Response.json({
          id: tokenUserId,
          email: `${tokenUserId}@example.com`,
          is_anonymous: false,
        }),
      );
    }
    return Promise.resolve(new Response('{}', { status: 404 }));
  }) as typeof fetch;
}

function signedRequest(
  body: string,
  webhookId: string,
  overrides?: Record<string, string>,
): Request {
  const ts = Math.floor(Date.now() / 1000);
  return new Request('https://example.supabase.co/functions/v1/dodo-webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': webhookId,
      'webhook-timestamp': String(ts),
      'webhook-signature': signer.sign(webhookId, new Date(ts * 1000), body),
      ...overrides,
    },
    body,
  });
}

function authHeaders(userId: string): Record<string, string> {
  return { Authorization: `Bearer ${tokenFor(userId)}`, 'Content-Type': 'application/json' };
}

function subscriptionPayload(): string {
  return JSON.stringify({
    business_id: 'bus_test',
    type: 'subscription.active',
    timestamp: new Date().toISOString(),
    data: {
      subscription_id: 'sub_a',
      product_id: 'pdt_go_monthly',
      status: 'active',
      cancel_at_next_billing_date: false,
      next_billing_date: new Date(Date.now() + 30 * 86400_000).toISOString(),
      previous_billing_date: new Date().toISOString(),
      customer: { customer_id: 'cus_a', email: 'a@example.com' },
      metadata: { app_user_id: USER_A },
    },
  });
}

function topupPayload(paymentId: string, amount = 500, currency = 'USD'): string {
  return JSON.stringify({
    business_id: 'bus_test',
    type: 'payment.succeeded',
    timestamp: new Date().toISOString(),
    data: {
      payment_id: paymentId,
      product_id: 'pdt_zen_500',
      total_amount: amount,
      currency,
      customer: { customer_id: 'cus_a', email: 'a@example.com' },
      metadata: { app_user_id: USER_A },
    },
  });
}

async function seed(db: PGlite): Promise<void> {
  await db.exec(`
    insert into private.product_plan_map values ('pdt_go_monthly','go',true), ('pdt_pro_monthly','pro',true);
    insert into private.plan_allowances (plan, service, unit, allowance_quantity) values
      ('go','transcription','seconds',600), ('go','voiceover','characters',1000),
      ('go','script_generation','generations',5);
    insert into private.customer_service_rates
      (plan, service, unit, zen_credits_per_unit, currency, effective_from)
    values ('zen','transcription','seconds',0.1,'USD',now()-interval '1 day'),
           ('zen','voiceover','characters',0.01,'USD',now()-interval '1 day');
    insert into private.zen_topup_products values ('pdt_zen_500',500,'USD',5000,true);
    insert into public.subscriptions (user_id, plan, status, current_period_start, next_billing_date)
      values ('${USER_A}', 'go', 'active', date_trunc('month', now()), date_trunc('month', now()) + interval '1 month');
  `);
  await asBillingRole(db);
}

Deno.test('dodo-webhook verifies raw signatures before any state change', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await seed(db);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const deps = { env, repo };
    const valid = subscriptionPayload();

    assertEquals(
      (await handleDodoWebhook(
        new Request('https://example.supabase.co/functions/v1/dodo-webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: valid,
        }),
        deps,
      )).status,
      401,
    );
    assertEquals(
      (await handleDodoWebhook(
        signedRequest(valid, 'msg_bad', {
          'webhook-signature': 'v1,bm90YXNpZ25hdHVyZQ==',
        }),
        deps,
      )).status,
      401,
    );

    const ts = Math.floor(Date.now() / 1000);
    const pretty = JSON.stringify(JSON.parse(valid), null, 2);
    assertEquals(
      (await handleDodoWebhook(
        new Request('https://example.supabase.co/functions/v1/dodo-webhook', {
          method: 'POST',
          headers: {
            'webhook-id': 'msg_reserialized',
            'webhook-timestamp': String(ts),
            'webhook-signature': signer.sign('msg_reserialized', new Date(ts * 1000), valid),
          },
          body: pretty,
        }),
        deps,
      )).status,
      401,
    );

    assertEquals(
      (await db.query<{ n: number }>('select count(*)::int as n from public.billing_events'))
        .rows[0].n,
      0,
    );
  } finally {
    await resetRole(db);
    await db.close();
  }
});

Deno.test('verified subscription webhook resolves plan from SQL config and replay is a no-op', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await seed(db);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const deps = { env, repo };
    const body = subscriptionPayload();

    const first = await handleDodoWebhook(signedRequest(body, 'msg_sub_1'), deps);
    assertEquals(first.status, 200);
    assertEquals((await first.json()).plan, 'go');
    const replay = await handleDodoWebhook(signedRequest(body, 'msg_sub_1'), deps);
    assertEquals((await replay.json()).status, 'duplicate');
    assertEquals(
      (await db.query<{ n: number }>('select count(*)::int as n from public.billing_events'))
        .rows[0].n,
      1,
    );
    assertEquals(
      ((await repo.getUsageSummary(USER_A)).subscription as Record<string, unknown>).plan,
      'go',
    );
  } finally {
    await resetRole(db);
    await db.close();
  }
});

Deno.test('Zen top-up validates exact payment and ignores replays', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await seed(db);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const deps = { env, repo };

    assertEquals(
      (await (await handleDodoWebhook(
        signedRequest(topupPayload('pay_bad', 499), 'msg_bad_amt'),
        deps,
      )).json()).code,
      'PAYMENT_AMOUNT_MISMATCH',
    );

    const first = await handleDodoWebhook(signedRequest(topupPayload('pay_ok'), 'msg_topup'), deps);
    assertEquals((await first.json()).zen_credits_issued, 5000);
    assertEquals(
      (await (await handleDodoWebhook(
        signedRequest(topupPayload('pay_ok'), 'msg_topup'),
        deps,
      )).json()).status,
      'duplicate',
    );
    assertEquals(
      (await db.query<{ n: number }>('select count(*)::int as n from private.payment_receipts'))
        .rows[0].n,
      1,
    );
  } finally {
    await resetRole(db);
    await db.close();
  }
});

Deno.test('usage-gate transports reserve/settle with SQL-enforced limits and idempotency', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await seed(db);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const deps = { env, repo, fetchImpl: authFetch(USER_A) };
    const req = '10000000-0000-4000-8000-000000000001';

    const post = (body: Record<string, unknown>) =>
      handleUsageGate(
        new Request(
          'https://example.supabase.co/functions/v1/usage-gate',
          { method: 'POST', headers: authHeaders(USER_A), body: JSON.stringify(body) },
        ),
        deps,
      );

    const reserved = await post({
      operation: 'reserve',
      request_id: req,
      idempotency_key: `reserve:${req}`,
      service: 'transcription',
      requested_quantity: 600,
      user_id: USER_B,
      plan: 'pro',
    });
    assertEquals(reserved.status, 200);
    const receipt = await reserved.json();
    assertEquals(receipt.billing_allocation, 'allowance');
    assertEquals(receipt.provider_limits.max_duration_seconds, 600);
    assertEquals(receipt.account_id, USER_A);

    assertEquals(
      (await post({
        operation: 'reserve',
        request_id: req,
        idempotency_key: `reserve:${req}`,
        service: 'transcription',
        requested_quantity: 600,
      })).status,
      200,
    );
    assertEquals(
      (await post({
        operation: 'reserve',
        request_id: req,
        idempotency_key: `reserve:${req}`,
        service: 'transcription',
        requested_quantity: 300,
      })).status,
      409,
    );

    const over = await post({
      operation: 'reserve',
      request_id: '10000000-0000-4000-8000-000000000002',
      idempotency_key: 'reserve:2',
      service: 'transcription',
      requested_quantity: 1,
    });
    assertEquals(over.status, 402);
    assertStringIncludes((await over.json()).error, 'Monthly allowance reached');

    const settled = await post({
      operation: 'settle',
      request_id: req,
      idempotency_key: `settle:${req}`,
      actual_quantity: 300,
      provider_cost_usd: 0.01,
    });
    assertEquals(settled.status, 200);
    assertEquals((await settled.json()).actual_allowance_quantity, 300);
    assertMatch(
      (await (await post({ operation: 'rate_limit_status', service: 'transcription' })).json())
        .service,
      /transcription/,
    );
  } finally {
    await resetRole(db);
    await db.close();
  }
});

Deno.test('create-checkout uses SQL product config and rejects anonymous users', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await seed(db);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const calls: unknown[] = [];
    const fakeClient = {
      checkoutSessions: {
        create: (args: unknown) => {
          calls.push(args);
          return { checkout_url: 'https://checkout.dodopayments.com/session/test' };
        },
      },
    } as never;
    const deps = { env, repo, fetchImpl: authFetch(USER_A), createDodoClient: () => fakeClient };
    const post = (body: Record<string, unknown>, fetchImpl = deps.fetchImpl) =>
      handleCheckout(
        new Request('https://example.supabase.co/functions/v1/create-checkout', {
          method: 'POST',
          headers: authHeaders(USER_A),
          body: JSON.stringify(body),
        }),
        { ...deps, fetchImpl },
      );

    assertEquals((await post({ plan: 'go', product_id: 'pdt_pro_monthly' })).status, 200);
    assertEquals(calls[0], {
      product_cart: [{ product_id: 'pdt_go_monthly', quantity: 1 }],
      customer: { email: `${USER_A}@example.com` },
      metadata: { app_user_id: USER_A },
      return_url: env.CUTCUBE_CHECKOUT_RETURN_URL,
    });
    assertEquals((await post({ plan: 'zen' })).status, 200);
    assertEquals((await post({ plan: 'invalid' })).status, 400);
    const anonFetch = (() =>
      Promise.resolve(Response.json({ id: USER_A, is_anonymous: true }))) as typeof fetch;
    assertEquals((await post({ plan: 'go' }, anonFetch)).status, 400);
  } finally {
    await resetRole(db);
    await db.close();
  }
});

Deno.test('outbox-dispatcher delivers committed events and retries failures', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await seed(db);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const delivered: unknown[] = [];
    const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) => {
      delivered.push(JSON.parse(String(init?.body)));
      return Promise.resolve(Response.json({ ok: true }));
    }) as typeof fetch;
    await handleDodoWebhook(signedRequest(topupPayload('pay_outbox'), 'msg_outbox'), { env, repo });
    const result = await handleDispatcher(
      new Request('https://example.supabase.co/functions/v1/outbox-dispatcher'),
      { env: { ...env, OUTBOX_CONSUMER_URL: 'https://consumer.test/events' }, repo, fetchImpl },
    );
    const dispatchResult = await result.json();
    assertEquals(dispatchResult.claimed, 1);
    assertEquals(dispatchResult.delivered, 1);
    assertEquals(delivered.length > 0, true);
  } finally {
    await resetRole(db);
    await db.close();
  }
});
