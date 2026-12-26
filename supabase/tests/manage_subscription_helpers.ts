import { Webhook } from 'standardwebhooks';
import type { PGlite } from '@electric-sql/pglite';
import type { SqlClient } from '../functions/_shared/db.ts';
import type { Env } from '../functions/_shared/env.ts';

export const USER_A = '11111111-1111-4111-8111-111111111111';
const WEBHOOK_SECRET = 'whsec_' + btoa('test-webhook-secret-0123456789');
export const env: Env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'test-publishable-key',
  DODO_PAYMENTS_API_KEY: 'dodo_test_key',
  DODO_PAYMENTS_WEBHOOK_KEY: WEBHOOK_SECRET,
  DODO_PAYMENTS_ENVIRONMENT: 'test_mode',
  CUTCUBE_CHECKOUT_RETURN_URL: 'https://cutcube.app/billing/return',
};
const signer = new Webhook(WEBHOOK_SECRET);
export const ENDPOINT = 'https://example.supabase.co/functions/v1/manage-subscription';

export function pgliteSqlClient(db: PGlite): SqlClient {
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

export function authFetch(tokenUserId: string): typeof fetch {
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

export function signedRequest(body: string, webhookId: string): Request {
  const ts = Math.floor(Date.now() / 1000);
  return new Request('https://example.supabase.co/functions/v1/dodo-webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': webhookId,
      'webhook-timestamp': String(ts),
      'webhook-signature': signer.sign(webhookId, new Date(ts * 1000), body),
    },
    body,
  });
}

export function managementRequest(
  method: string,
  body?: Record<string, unknown>,
  options?: { user?: string; url?: string },
): Request {
  return new Request(options?.url ?? ENDPOINT, {
    method,
    headers: authHeaders(options?.user ?? USER_A),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function seedAccount(db: PGlite): Promise<void> {
  const future = new Date(Date.now() + 30 * 86400_000).toISOString();
  await db.exec(`
    insert into private.product_plan_map values ('pdt_go_monthly','go',true), ('pdt_pro_monthly','pro',true);
    insert into public.subscriptions
      (user_id, plan, status, dodo_subscription_id, dodo_customer_id, product_id,
       current_period_start, next_billing_date, current_period_end)
    values ('${USER_A}', 'go', 'active', 'sub_a', 'cus_a', 'pdt_go_monthly',
            now(), '${future}', '${future}');
  `);
}

export function fakeDodo(calls: { name: string; args: unknown[] }[]) {
  const future = new Date(Date.now() + 30 * 86400_000).toISOString();
  return {
    subscriptions: {
      update: (id: string, body: Record<string, unknown>) => {
        calls.push({ name: 'subscriptions.update', args: [id, body] });
        return {
          subscription_id: id,
          status: body.cancel_at_next_billing_date ? 'cancelled' : 'active',
          cancel_at_next_billing_date: body.cancel_at_next_billing_date,
          next_billing_date: future,
        };
      },
    },
    payments: {
      retrieve: (id: string) => {
        calls.push({ name: 'payments.retrieve', args: [id] });
        return {
          payment_id: id,
          status: 'succeeded',
          total_amount: 999,
          currency: 'USD',
          customer: { customer_id: id === 'pay_b' ? 'cus_other' : 'cus_a' },
        };
      },
      retrieveLineItems: (id: string) => {
        calls.push({ name: 'payments.retrieveLineItems', args: [id] });
        return {
          currency: 'USD',
          partial_refund_allowed: true,
          items: [{ items_id: 'item_1', amount: 999, refundable_amount: 999, tax: 0 }],
        };
      },
      list: (params: unknown) => {
        calls.push({ name: 'payments.list', args: [params] });
        return {
          items: [{
            payment_id: 'pay_a',
            created_at: new Date().toISOString(),
            total_amount: 999,
            currency: 'USD',
            status: 'succeeded',
            customer: { customer_id: 'cus_a' },
          }],
        };
      },
    },
    refunds: {
      create: (body: Record<string, unknown>) => {
        calls.push({ name: 'refunds.create', args: [body] });
        return {
          refund_id: 'rfd_1',
          amount: 500,
          currency: 'USD',
          status: 'pending',
          created_at: new Date().toISOString(),
        };
      },
    },
    invoices: {
      list: (params: unknown) => {
        calls.push({ name: 'invoices.list', args: [params] });
        return {
          items: [{
            invoice_id: 'inv_1',
            created_at: new Date().toISOString(),
            memo: 'Go plan',
            total_amount: 999,
            currency: 'USD',
            status: 'paid',
            amount_refunded: 0,
          }],
        };
      },
    },
    customers: {
      retrievePaymentMethods: (id: string) => {
        calls.push({ name: 'customers.retrievePaymentMethods', args: [id] });
        return {
          items: [{
            payment_method_id: 'pm_1',
            payment_method: 'card',
            card: {
              card_network: 'Visa',
              last4_digits: '4242',
              expiry_month: '12',
              expiry_year: '2030',
            },
          }],
        };
      },
      customerPortal: {
        create: (id: string, body: unknown) => {
          calls.push({ name: 'customers.customerPortal.create', args: [id, body] });
          return { link: 'https://portal.dodopayments.com/session/test' };
        },
      },
    },
  } as never;
}
