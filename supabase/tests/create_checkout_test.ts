import { assertEquals } from '@std/assert';
import type { PGlite } from '@electric-sql/pglite';
import { addUser, createSchemaDb, resetRole } from './db.ts';
import { createSqlRepo, type SqlClient } from '../functions/_shared/db.ts';
import type { Env } from '../functions/_shared/env.ts';
import { handle as handleCheckout } from '../functions/create-checkout/index.ts';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

const env: Env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-publishable-key',
  DODO_PAYMENTS_API_KEY: 'dodo_test_key',
  DODO_PAYMENTS_WEBHOOK_KEY: 'whsec_test',
  DODO_PAYMENTS_ENVIRONMENT: 'test_mode',
  CUTCUBE_CHECKOUT_RETURN_URL: 'https://cutcube.app/billing/return',
};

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

function authHeaders(userId: string): Record<string, string> {
  return { Authorization: `Bearer ${userId}`, 'Content-Type': 'application/json' };
}

Deno.test('create-checkout uses SQL product config and rejects anonymous users', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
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
    const deps = { env, repo, fetchImpl: authHeaders(USER_A), createDodoClient: () => fakeClient };
    const post = (body: Record<string, unknown>, fetchImpl = deps.fetchImpl) =>
      handleCheckout(
        new Request('https://example.supabase.co/functions/v1/create-checkout', {
          method: 'POST',
          headers: authHeaders(USER_A),
          body: JSON.stringify(body),
        }),
        { ...deps, fetchImpl },
      );

    assertEquals((await post({ plan: 'go', product_id: 'pdt_go_monthly' })).status, 200);
    assertEquals(calls[0], {
      product_cart: [{ product_id: 'pdt_go_monthly', quantity: 1 }],
      customer: { email: `${USER_A}@example.com` },
      metadata: { app_user_id: USER_A },
      return_url: env.CUTCUBE_CHECKOUT_RETURN_URL,
    });
    assertEquals((await post({ plan: 'zen' })).status, 200);
    assertEquals((await post({ plan: 'invalid' })).status, 400);
  } finally {
    await resetRole(db);
    await db.close();
  }
});
