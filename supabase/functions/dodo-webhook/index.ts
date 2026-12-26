import DodoPayments from 'dodopayments';
import {
  toBillingEventArgs,
  toZenTopupArgs,
  type VerifiedWebhookEvent,
} from '../_shared/billing.ts';
import { createSqlClient, createSqlRepo, type SqlRepo } from '../_shared/db.ts';
import { dodoEnvironment, type Env, readEnv } from '../_shared/env.ts';
import { corsHeaders, errorResponse, isPreflight, json } from '../_shared/http.ts';

export interface WebhookDeps {
  env: Env;
  repo: SqlRepo;
  createDodoClient?: (env: Env) => DodoPayments;
}

const SUBSCRIPTION_EVENTS = new Set([
  'subscription.active',
  'subscription.renewed',
  'subscription.updated',
  'subscription.plan_changed',
  'subscription.past_due',
  'subscription.on_hold',
  'subscription.paused',
  'subscription.unpaused',
  'subscription.update_payment_method',
  'subscription.cancelled',
  'subscription.failed',
  'subscription.expired',
]);
const RE_READ_EVENTS = new Set([
  'subscription.paused',
  'subscription.unpaused',
  'subscription.cancelled',
]);

function client(env: Env): DodoPayments {
  return new DodoPayments({
    bearerToken: env.DODO_PAYMENTS_API_KEY ?? '',
    webhookKey: env.DODO_PAYMENTS_WEBHOOK_KEY ?? '',
    environment: dodoEnvironment(env),
  });
}

export async function handle(req: Request, deps: WebhookDeps): Promise<Response> {
  if (isPreflight(req)) return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (!deps.env.DODO_PAYMENTS_WEBHOOK_KEY) {
    return errorResponse('Webhook signing secret is not configured', 503, req);
  }

  const raw = await req.text();
  const headers = {
    'webhook-id': req.headers.get('webhook-id') ?? '',
    'webhook-signature': req.headers.get('webhook-signature') ?? '',
    'webhook-timestamp': req.headers.get('webhook-timestamp') ?? '',
  };
  if (!headers['webhook-id'] || !headers['webhook-signature'] || !headers['webhook-timestamp']) {
    return errorResponse('Invalid signature', 401, req);
  }

  let event: VerifiedWebhookEvent;
  try {
    const dodo = deps.createDodoClient ? deps.createDodoClient(deps.env) : client(deps.env);
    const unwrapped = dodo.webhooks.unwrap(raw, { headers });
    event = {
      type: unwrapped.type,
      timestamp: unwrapped.timestamp,
      data: unwrapped.data as unknown as Record<string, unknown>,
    };
  } catch {
    return errorResponse('Invalid signature', 401, req);
  }

  let data = event.data;
  if (
    RE_READ_EVENTS.has(event.type) && deps.env.DODO_PAYMENTS_API_KEY &&
    typeof data.subscription_id === 'string'
  ) {
    try {
      const dodo = deps.createDodoClient ? deps.createDodoClient(deps.env) : client(deps.env);
      const current = await dodo.subscriptions.retrieve(data.subscription_id);
      data = {
        ...data,
        ...(current as unknown as Record<string, unknown>),
        status: current.status,
        cancel_at_next_billing_date: current.cancel_at_next_billing_date,
        next_billing_date: current.next_billing_date,
      };
    } catch (error) {
      console.error('Could not re-read Dodo subscription', error);
      return errorResponse('Could not confirm subscription state', 502, req);
    }
  }

  const verified = { ...event, data };
  try {
    if (SUBSCRIPTION_EVENTS.has(event.type)) {
      return json(
        await deps.repo.applyBillingEvent(toBillingEventArgs(headers['webhook-id'], verified)),
        200,
        req,
      );
    }
    if (event.type === 'payment.succeeded') {
      const args = toZenTopupArgs(headers['webhook-id'], verified);
      const product = args.dodoProductId
        ? await deps.repo.zenProductActive(args.dodoProductId)
        : false;
      if (!product) {
        return json({ received: true, status: 'ignored', reason: 'not_a_zen_topup' }, 200, req);
      }
      return json(await deps.repo.applyZenTopup(args), 200, req);
    }
    if (event.type === 'refund.succeeded' || event.type === 'refund.failed') {
      const refundId = typeof data.refund_id === 'string' ? data.refund_id : null;
      if (!refundId) {
        return json({ received: true, status: 'ignored', reason: 'missing_refund_id' }, 200, req);
      }
      return json(
        await deps.repo.applyRefundEvent({
          dodoRefundId: refundId,
          status: event.type === 'refund.succeeded' ? 'succeeded' : 'failed',
          providerStatus: typeof data.status === 'string' ? data.status : null,
          amountMinorUnits: typeof data.amount === 'number' ? data.amount : null,
          currency: typeof data.currency === 'string' ? data.currency : null,
        }),
        200,
        req,
      );
    }
    return json({ received: true, status: 'ignored' }, 200, req);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('IDEMPOTENCY_CONFLICT') || message.includes('OWNERSHIP_MISMATCH')) {
      return errorResponse('Conflicting request or payment ownership', 409, req);
    }
    console.error('Webhook processing failed', error);
    return errorResponse('Webhook processing failed', 500, req);
  }
}

if (import.meta.main) {
  const env = readEnv();
  const dbUrl = env.SUPABASE_DB_URL;
  if (!dbUrl) throw new Error('SUPABASE_DB_URL is required by dodo-webhook');
  Deno.serve((req) => handle(req, { env, repo: createSqlRepo(createSqlClient(dbUrl)) }));
}
