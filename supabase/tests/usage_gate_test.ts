import { assertEquals, assertMatch } from '@std/assert';
import type { PGlite } from '@electric-sql/pglite';
import { addUser, createSchemaDb, resetRole } from './db.ts';
import { createSqlRepo, type SqlClient } from '../functions/_shared/db.ts';
import type { Env } from '../functions/_shared/env.ts';
import { handle as handleUsageGate } from '../functions/usage-gate/index.ts';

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

Deno.test('usage-gate transports reserve/settle with SQL-enforced limits and idempotency', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const deps = { env, repo, fetchImpl: async () => new Response() };
    const req = '10000000-0000-4000-8000-000000000001';

    const post = (body: Record<string, unknown>) =>
      handleUsageGate(
        new Request(
          'https://example.supabase.co/functions/v1/usage-gate',
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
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
