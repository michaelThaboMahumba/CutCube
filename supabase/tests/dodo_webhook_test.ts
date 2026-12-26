import { assertEquals, assertMatch, assertStringIncludes } from '@std/assert';
import { Webhook } from 'standardwebhooks';
import type { PGlite } from '@electric-sql/pglite';
import { addUser, asBillingRole, createSchemaDb, resetRole } from './db.ts';
import { createSqlRepo, type SqlClient } from '../functions/_shared/db.ts';
import type { Env } from '../functions/_shared/env.ts';
import { handle as handleDodoWebhook } from '../functions/dodo-webhook/index.ts';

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

Deno.test('dodo-webhook verifies raw signatures before any state change', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await asBillingRole(db);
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
    await asBillingRole(db);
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
