import DodoPayments from 'dodopayments';
import { authenticateRequest } from '../_shared/auth.ts';
import { createSqlClient, createSqlRepo } from '../_shared/db.ts';
import { readEnv } from '../_shared/env.ts';
import { corsHeaders, errorResponse, isPreflight, json } from '../_shared/http.ts';
import {
  allocateRefundItems,
  isoOrNull,
  mapDodoStatus,
  mapInvoice,
  mapPayment,
  mapPaymentMethod,
  normalizeRefundStatus,
  paymentCurrency,
  paymentCustomerId,
  paymentRefundStatus,
  paymentStatus,
  paymentTotal,
} from '../_shared/management.ts';
import {
  dodoClient,
  managementAccount,
  type ManagementDeps,
  replayIfPresent,
  str,
} from '../_shared/management-server.ts';

export type { ManagementDeps };

async function handleHistory(
  req: Request,
  deps: ManagementDeps,
  accountId: string,
): Promise<Response> {
  if (!deps.env.DODO_PAYMENTS_API_KEY) {
    return errorResponse('Billing is not configured', 503, req);
  }
  const { customerId } = await managementAccount(accountId, deps.repo);
  if (!customerId) return json({ invoices: [], payments: [], paymentMethods: [] }, 200, req);

  const dodo = dodoClient(deps.env, deps);
  try {
    const [invoicePage, paymentPage, methodResponse] = await Promise.all([
      dodo.invoices.list({ customer_id: customerId, page_size: 20 }),
      dodo.payments.list({ customer_id: customerId, page_size: 10, status: 'succeeded' }),
      dodo.customers.retrievePaymentMethods(customerId),
    ]);
    const invoices = (Array.isArray(invoicePage.items) ? invoicePage.items : []).map(mapInvoice);
    const payments = (Array.isArray(paymentPage.items) ? paymentPage.items : []).map(mapPayment);
    const methods = (Array.isArray(methodResponse.items) ? methodResponse.items : [])
      .map(mapPaymentMethod);
    return json({ invoices, payments, paymentMethods: methods }, 200, req);
  } catch (error) {
    console.error('Could not load billing history', error);
    return errorResponse('Could not load billing history', 502, req);
  }
}

async function handlePortal(
  req: Request,
  deps: ManagementDeps,
  accountId: string,
): Promise<Response> {
  if (!deps.env.DODO_PAYMENTS_API_KEY) {
    return errorResponse('Billing is not configured', 503, req);
  }
  const { customerId } = await managementAccount(accountId, deps.repo);
  if (!customerId) return errorResponse('No billing account found', 404, req);
  try {
    const dodo = dodoClient(deps.env, deps);
    const session = await dodo.customers.customerPortal.create(customerId, {
      return_url: deps.env.CUTCUBE_CHECKOUT_RETURN_URL ?? 'https://cutcube.app/billing/return',
    });
    if (!session.link) return errorResponse('Could not open billing portal', 502, req);
    return json({ url: session.link }, 200, req);
  } catch (error) {
    console.error('Could not create billing portal link', error);
    return errorResponse('Could not open billing portal', 502, req);
  }
}

async function handleSubscriptionAction(
  req: Request,
  deps: ManagementDeps,
  accountId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const action = body.action === 'resume' ? 'resume' : 'cancel';
  if (!deps.env.DODO_PAYMENTS_API_KEY) {
    return errorResponse('Billing is not configured', 503, req);
  }
  const { management } = await managementAccount(accountId, deps.repo);
  const subscriptionId = str(management.dodo_subscription_id);
  if (!subscriptionId || management.has_subscription !== true) {
    return errorResponse('No subscription to manage.', 404, req);
  }

  const plan = str(body.plan) ?? str(management.plan) ?? '';
  const fingerprint = `${action}:${plan}`;
  const key = str(body.idempotencyKey) ?? `${action}:${crypto.randomUUID()}`;
  const replay = await replayIfPresent(deps, accountId, action, key, fingerprint);
  if (replay) return json(replay, 200, req);

  const dodo = dodoClient(deps.env, deps);
  try {
    const updated = await dodo.subscriptions.update(subscriptionId, {
      cancel_at_next_billing_date: action === 'cancel',
    });
    const status = action === 'cancel' ? 'cancelled' : (mapDodoStatus(updated.status) ?? 'active');
    const receipt = await deps.repo.applySubscriptionChange({
      accountId,
      action,
      idempotencyKey: key,
      requestFingerprint: fingerprint,
      dodoSubscriptionId: subscriptionId,
      status,
      cancelAtNextBillingDate: action === 'cancel',
      nextBillingDate: isoOrNull(updated.next_billing_date) ??
        isoOrNull(management.next_billing_date),
      currentPeriodStart: isoOrNull(updated.previous_billing_date) ??
        isoOrNull(management.current_period_start),
      currentPeriodEnd: isoOrNull(updated.next_billing_date) ??
        isoOrNull(management.current_period_end),
    });
    return json(receipt, 200, req);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('IDEMPOTENCY_CONFLICT')) {
      return errorResponse('Conflicting request', 409, req);
    }
    console.error('Could not update subscription', error);
    return errorResponse('Could not update subscription', 502, req);
  }
}

async function handleRefund(
  req: Request,
  deps: ManagementDeps,
  accountId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  if (!deps.env.DODO_PAYMENTS_API_KEY) {
    return errorResponse('Billing is not configured', 503, req);
  }
  const paymentId = str(body.paymentId);
  if (!paymentId) return errorResponse('Choose a payment to refund.', 400, req);
  const reason = str(body.reason)?.slice(0, 3000) ?? null;
  const requestedAmount = body.amountMinor;
  if (
    requestedAmount !== undefined && requestedAmount !== null &&
    (typeof requestedAmount !== 'number' || !Number.isInteger(requestedAmount) ||
      requestedAmount <= 0)
  ) {
    return errorResponse('Enter a valid refund amount.', 400, req);
  }
  const amountInput = typeof requestedAmount === 'number' ? requestedAmount : null;
  const fingerprint = `refund:${paymentId}:${amountInput ?? 'full'}:${reason ?? ''}`;
  const key = str(body.idempotencyKey) ?? `refund:${crypto.randomUUID()}`;
  const replay = await replayIfPresent(deps, accountId, 'refund', key, fingerprint);
  if (replay) return json(replay, 200, req);

  const { customerId } = await managementAccount(accountId, deps.repo);
  if (!customerId) return errorResponse('No billing account found', 404, req);

  const dodo = dodoClient(deps.env, deps);
  let payment: unknown;
  try {
    payment = await dodo.payments.retrieve(paymentId);
  } catch (error) {
    console.error('Could not load payment for refund', error);
    return errorResponse('Could not find that payment.', 404, req);
  }
  if (paymentCustomerId(payment) !== customerId) {
    return errorResponse('Could not find that payment.', 404, req);
  }
  const paymentState = paymentStatus(payment);
  if (paymentState && paymentState !== 'succeeded') {
    return errorResponse('Only completed payments can be refunded.', 400, req);
  }
  if (paymentRefundStatus(payment) === 'full') {
    return errorResponse('This payment has already been refunded.', 409, req);
  }
  const total = paymentTotal(payment);
  const currency = paymentCurrency(payment);
  const amountMinor = amountInput ?? total;
  if (amountMinor <= 0 || (total > 0 && amountMinor > total)) {
    return errorResponse('Refund amount exceeds the payment total.', 400, req);
  }

  try {
    let items: { item_id: string; amount: number }[] | undefined;
    if (amountMinor < total) {
      const lineItems = await dodo.payments.retrieveLineItems(paymentId);
      const allocated = allocateRefundItems(lineItems.items, amountMinor);
      if (!allocated) {
        return errorResponse('Refund amount exceeds the refundable balance.', 400, req);
      }
      items = allocated;
    }
    const refund = await dodo.refunds.create({
      payment_id: paymentId,
      currency: currency as NonNullable<
        Parameters<DodoPayments['refunds']['create']>[0]['currency']
      >,
      items,
      reason,
      metadata: { app_user_id: accountId },
    });
    if (!refund.refund_id) return errorResponse('Refund was not accepted.', 502, req);
    const normalized = normalizeRefundStatus(refund.status);
    const refundRecord = {
      id: refund.refund_id,
      paymentId,
      amountMinor: typeof refund.amount === 'number' ? refund.amount : amountMinor,
      currency: refund.currency ?? currency,
      reason,
      status: normalized,
      providerStatus: refund.status ?? null,
      createdAt: refund.created_at ?? new Date().toISOString(),
    };
    const receipt = { ok: true, action: 'refund', refund: refundRecord };
    const stored = await deps.repo.recordRefundAction({
      accountId,
      idempotencyKey: key,
      requestFingerprint: fingerprint,
      dodoPaymentId: paymentId,
      dodoRefundId: refund.refund_id,
      amountMinorUnits: refundRecord.amountMinor,
      currency: refundRecord.currency,
      reason,
      status: normalized,
      providerStatus: refund.status ?? null,
      error: null,
      receipt,
    });
    return json(stored, 200, req);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('IDEMPOTENCY_CONFLICT')) {
      return errorResponse('Conflicting request', 409, req);
    }
    console.error('Could not process refund', error);
    return errorResponse('Could not process refund', 502, req);
  }
}

export async function handle(req: Request, deps: ManagementDeps): Promise<Response> {
  if (isPreflight(req)) return new Response(null, { status: 204, headers: corsHeaders(req) });
  const auth = await authenticateRequest(req, deps.env, deps.fetchImpl);
  if (!auth.ok) {
    return errorResponse(
      auth.reason === 'misconfigured' ? 'Billing is not configured' : 'Sign in to continue',
      auth.reason === 'misconfigured' ? 503 : 401,
      req,
    );
  }
  const accountId = auth.user.id;

  if (req.method === 'GET') {
    const view = new URL(req.url).searchParams.get('view');
    if (view === 'history') return handleHistory(req, deps, accountId);
    try {
      return json(await deps.repo.getSubscriptionManagement(accountId), 200, req);
    } catch (error) {
      console.error('Could not load subscription management', error);
      return errorResponse('Could not load billing details', 500, req);
    }
  }
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action;
  if (typeof action !== 'string') return errorResponse('Missing action', 400, req);

  try {
    if (action === 'cancel' || action === 'resume') {
      return await handleSubscriptionAction(req, deps, accountId, body as Record<string, unknown>);
    }
    if (action === 'refund') {
      return await handleRefund(req, deps, accountId, body as Record<string, unknown>);
    }
    if (action === 'portal') return await handlePortal(req, deps, accountId);
    return errorResponse('Unknown action', 400, req);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('IDEMPOTENCY_CONFLICT')) {
      return errorResponse('Conflicting request', 409, req);
    }
    console.error('Billing management failed', error);
    return errorResponse('Billing request failed', 500, req);
  }
}

if (import.meta.main) {
  const env = readEnv();
  const dbUrl = env.SUPABASE_DB_URL;
  if (!dbUrl) throw new Error('SUPABASE_DB_URL is required by manage-subscription');
  Deno.serve((req) => handle(req, { env, repo: createSqlRepo(createSqlClient(dbUrl)) }));
}
