import type { BillingEventArgs, ZenTopupArgs } from './db.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VerifiedWebhookEvent {
  type: string;
  timestamp?: string;
  data: Record<string, unknown>;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function timestamp(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

function customerOf(data: Record<string, unknown>): Record<string, unknown> {
  return typeof data.customer === 'object' && data.customer !== null
    ? (data.customer as Record<string, unknown>)
    : {};
}

function appUserId(data: Record<string, unknown>): string | null {
  const metadata = data.metadata;
  if (typeof metadata !== 'object' || metadata === null) return null;
  const id = str((metadata as Record<string, unknown>).app_user_id);
  return id && UUID.test(id) ? id : null;
}

/**
 * Pure extraction of fields from a signature-verified Dodo event.
 * Plan/status mapping, product validation, amounts and credit issuance are
 * decided exclusively by SQL configuration and SQL functions.
 */
export function toBillingEventArgs(
  webhookId: string,
  event: VerifiedWebhookEvent,
): BillingEventArgs {
  const data = event.data;
  return {
    webhookId,
    eventType: event.type,
    eventTimestamp: timestamp(event.timestamp),
    payload: data,
    metadataUserId: appUserId(data),
    dodoCustomerId: str(customerOf(data).customer_id),
    dodoSubscriptionId: str(data.subscription_id),
    productId: str(data.product_id),
    statusFromPayload: str(data.status),
    nextBillingDate: timestamp(data.next_billing_date),
    currentPeriodStart: timestamp(data.previous_billing_date),
    currentPeriodEnd: timestamp(data.next_billing_date),
    pastDueEndsAt: timestamp(data.past_due_ends_at),
    cancelAtNextBillingDate: data.cancel_at_next_billing_date === true,
  };
}

export function toZenTopupArgs(
  webhookId: string,
  event: VerifiedWebhookEvent,
): ZenTopupArgs {
  const data = event.data;
  const amount = typeof data.total_amount === 'number' ? data.total_amount : null;
  return {
    webhookId,
    eventType: event.type,
    eventTimestamp: timestamp(event.timestamp),
    payload: data,
    metadataUserId: appUserId(data),
    dodoCustomerId: str(customerOf(data).customer_id),
    dodoPaymentId: str(data.payment_id) ?? '',
    dodoProductId: str(data.product_id) ?? '',
    totalAmountMinorUnits: amount ?? 0,
    currency: str(data.currency) ?? '',
    idempotencyKey: `zen_topup:${str(data.payment_id) ?? webhookId}`,
  };
}
