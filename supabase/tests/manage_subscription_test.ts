import { assertEquals } from '@std/assert';
import { addUser, createSchemaDb, resetRole } from './db.ts';
import {
  authFetch,
  ENDPOINT,
  env,
  fakeDodo,
  managementRequest,
  pgliteSqlClient,
  seedAccount,
  signedRequest,
  USER_A,
} from './manage_subscription_helpers.ts';
import { createSqlRepo } from '../functions/_shared/db.ts';
import { handle as handleDodoWebhook } from '../functions/dodo-webhook/index.ts';
import { handle as handleManagement } from '../functions/manage-subscription/index.ts';

Deno.test('manage-subscription cancels, resumes, refunds and reports billing history', async () => {
  const db = await createSchemaDb();
  try {
    await addUser(db, USER_A);
    await seedAccount(db);
    const repo = createSqlRepo(pgliteSqlClient(db));
    const calls: { name: string; args: unknown[] }[] = [];
    const deps = {
      env,
      repo,
      fetchImpl: authFetch(USER_A),
      createDodoClient: () => fakeDodo(calls),
    };

    assertEquals(
      (await handleManagement(managementRequest('GET'), { ...deps, fetchImpl: authFetch('x') }))
        .status,
      401,
    );
    const initial = await handleManagement(managementRequest('GET'), deps);
    assertEquals(initial.status, 200);
    const initialBody = await initial.json();
    assertEquals(initialBody.dodo_subscription_id, 'sub_a');
    assertEquals(initialBody.has_subscription, true);

    const cancel = await handleManagement(
      managementRequest('POST', { action: 'cancel', plan: 'go', idempotencyKey: 'cancel:1' }),
      deps,
    );
    assertEquals(cancel.status, 200);
    const cancelBody = await cancel.json();
    assertEquals(cancelBody.subscription.status, 'cancelled');
    assertEquals(cancelBody.subscription.cancelAtNextBillingDate, true);
    assertEquals(Boolean(cancelBody.subscription.accessUntil), true);
    assertEquals(calls.filter((call) => call.name === 'subscriptions.update').length, 1);
    const storedCancel = await db.query<{ status: string; cancel_at_next_billing_date: boolean }>(
      'select status, cancel_at_next_billing_date from public.subscriptions where user_id = $1',
      [USER_A],
    );
    assertEquals(storedCancel.rows[0], { status: 'cancelled', cancel_at_next_billing_date: true });

    const replay = await handleManagement(
      managementRequest('POST', { action: 'cancel', plan: 'go', idempotencyKey: 'cancel:1' }),
      deps,
    );
    assertEquals(replay.status, 200);
    assertEquals(calls.filter((call) => call.name === 'subscriptions.update').length, 1);
    const conflict = await handleManagement(
      managementRequest('POST', { action: 'cancel', plan: 'pro', idempotencyKey: 'cancel:1' }),
      deps,
    );
    assertEquals(conflict.status, 409);

    const resume = await handleManagement(
      managementRequest('POST', { action: 'resume', plan: 'go', idempotencyKey: 'resume:1' }),
      deps,
    );
    assertEquals(resume.status, 200);
    const resumeBody = await resume.json();
    assertEquals(resumeBody.subscription.status, 'active');
    assertEquals(resumeBody.subscription.cancelAtNextBillingDate, false);

    const history = await handleManagement(
      managementRequest('GET', undefined, { url: `${ENDPOINT}?view=history` }),
      deps,
    );
    assertEquals(history.status, 200);
    const historyBody = await history.json();
    assertEquals(historyBody.invoices[0].id, 'inv_1');
    assertEquals(historyBody.paymentMethods[0].last4, '4242');
    assertEquals(historyBody.payments[0].refundable, true);

    const otherPayment = await handleManagement(
      managementRequest('POST', { action: 'refund', paymentId: 'pay_b', amountMinor: 500 }),
      deps,
    );
    assertEquals(otherPayment.status, 404);
    const invalidAmount = await handleManagement(
      managementRequest('POST', { action: 'refund', paymentId: 'pay_a', amountMinor: 5000 }),
      deps,
    );
    assertEquals(invalidAmount.status, 400);

    const refundBody = {
      action: 'refund',
      paymentId: 'pay_a',
      amountMinor: 500,
      reason: 'Not needed',
      idempotencyKey: 'refund:1',
    };
    const refund = await handleManagement(managementRequest('POST', refundBody), deps);
    assertEquals(refund.status, 200);
    const refundResult = await refund.json();
    assertEquals(refundResult.refund.id, 'rfd_1');
    assertEquals(refundResult.refund.amountMinor, 500);
    assertEquals(refundResult.refund.status, 'pending');
    const createdCall = calls.find((call) => call.name === 'refunds.create');
    assertEquals((createdCall?.args[0] as Record<string, unknown>).payment_id, 'pay_a');
    const storedRefund = await db.query<{ status: string }>(
      `select status from private.billing_management_actions
        where action = 'refund' and dodo_reference = 'rfd_1'`,
    );
    assertEquals(storedRefund.rows.length, 1);

    const refundReplay = await handleManagement(managementRequest('POST', refundBody), deps);
    assertEquals(refundReplay.status, 200);
    assertEquals(calls.filter((call) => call.name === 'refunds.create').length, 1);

    const portal = await handleManagement(managementRequest('POST', { action: 'portal' }), deps);
    assertEquals(portal.status, 200);
    assertEquals((await portal.json()).url, 'https://portal.dodopayments.com/session/test');

    const refundWebhook = signedRequest(
      JSON.stringify({
        business_id: 'bus_test',
        type: 'refund.succeeded',
        timestamp: new Date().toISOString(),
        data: { refund_id: 'rfd_1', status: 'succeeded', amount: 500, currency: 'USD' },
      }),
      'msg_refund_1',
    );
    assertEquals((await handleDodoWebhook(refundWebhook, { env, repo })).status, 200);
    const updated = await db.query<{ status: string; provider_status: string }>(
      `select status, provider_status from private.billing_management_actions
        where action = 'refund' and dodo_reference = 'rfd_1'`,
    );
    assertEquals(updated.rows[0].status, 'succeeded');
    assertEquals(updated.rows[0].provider_status, 'succeeded');
  } finally {
    await resetRole(db);
    await db.close();
  }
});
