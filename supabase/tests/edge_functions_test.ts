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

const env: Env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-publishable-key',
  DODO_PAYMENTS_API_KEY: 'dodo_test_key',
  DODO_PAYMENTS_WEBHOOK_KEY: 'whsec_test',
  DODO_PAYMENTS_ENVIRONMENT: 'test_mode',
  CUTCUBE_CHECKOUT_RETURN_URL: 'https://cutcube.app/billing/return',
};

const WEBHOOK_SECRET = 'whsec_' + btoa('test-webhook-secret-0123456789');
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
