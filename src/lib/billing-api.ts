import type { InvoiceItem } from '@/components/billingsdk/invoice-history';
import type { CheckoutMethod, Usage } from '@/lib/billingsdk-config';
import { openExternal } from '@/lib/links';
import type { UsageSummary } from '@/lib/usage-api';
import { useAuthStore } from '@/stores/auth';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export class BillingError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'BillingError';
    this.status = status;
  }
}

export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function callFunction<T>(name: string, init: RequestInit = {}): Promise<T> {
  if (!SUPABASE_URL || !ANON_KEY) {
    throw new BillingError('Billing is not available in this build.');
  }
  const token = useAuthStore.getState().session?.access_token;
  if (!token) {
    throw new BillingError('Sign in to manage billing.');
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      apikey: ANON_KEY,
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new BillingError(body?.error ?? 'Billing is temporarily unavailable.', response.status);
  }
  return (await response.json()) as T;
}

export interface RefundRecord {
  id: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  reason: string | null;
  status: 'succeeded' | 'pending' | 'failed';
  providerStatus: string | null;
  createdAt: string;
}

export interface SubscriptionManagement {
  plan: string;
  status: string;
  dodo_subscription_id: string | null;
  dodo_customer_id: string | null;
  product_id: string | null;
  cancel_at_next_billing_date: boolean;
  access_until: string | null;
  next_billing_date: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  has_subscription: boolean;
  refunds: RefundRecord[];
}

export interface ServerInvoice {
  id: string;
  date: string;
  description: string;
  amountMinor: number;
  currency: string;
  status: InvoiceItem['status'];
  invoiceUrl?: string | null;
}

export interface BillingPayment {
  id: string;
  date: string;
  description: string;
  amountMinor: number;
  currency: string;
  status: string;
  refundStatus: string | null;
  refundable: boolean;
}

export interface BillingPaymentMethod {
  id: string;
  type: string;
  brand: string | null;
  last4: string | null;
  expMonth: string | null;
  expYear: string | null;
  lastUsedAt: string | null;
}

export interface BillingHistory {
  invoices: ServerInvoice[];
  payments: BillingPayment[];
  paymentMethods: BillingPaymentMethod[];
}

export interface SubscriptionReceipt {
  ok: true;
  action: 'cancel' | 'resume';
  subscription: {
    plan: string;
    status: string;
    cancelAtNextBillingDate: boolean;
    accessUntil: string | null;
    nextBillingDate: string | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    hasSubscription: boolean;
  };
}

export interface RefundReceipt {
  ok: true;
  action: 'refund';
  refund: RefundRecord;
}

/** Presentation view of the server-authoritative `UsageSummary`. */
export interface BillingSummary {
  plan: string;
  status?: 'active' | 'inactive' | 'past_due' | 'cancelled';
  price?: string;
  renewalDate?: string;
  paymentMethod?: string;
  paymentMethodsUrl?: string;
  zenBalance?: number;
  periodEnd?: string;
  allowances: Usage[];
  invoices?: InvoiceItem[];
}

const SERVICE_LABELS: Record<string, string> = {
  transcription: 'Cloud transcription',
  voiceover: 'AI voiceovers',
  script_generation: 'Script generations',
};

const STATUSES = new Set(['active', 'inactive', 'past_due', 'cancelled']);

/** Maps the shared usage cache to billing presentation without recalculating entitlements. */
export function mapUsageSummary(data: UsageSummary): BillingSummary {
  const plan = data.subscription.entitled ? data.subscription.plan : 'none';
  const status = STATUSES.has(data.subscription.status)
    ? (data.subscription.status as NonNullable<BillingSummary['status']>)
    : 'inactive';

  const allowances: Usage[] = data.services
    .filter((service) => service.allowance > 0)
    .map((service) => ({
      name: SERVICE_LABELS[service.service] ?? service.service,
      usage: Number(service.consumed) + Number(service.reserved),
      limit: Number(service.allowance),
    }));

  return {
    plan,
    status,
    renewalDate: data.subscription.period_end ?? undefined,
    periodEnd: data.period.end,
    zenBalance: Number(data.zen.available_credits),
    allowances,
  };
}

export function formatMinor(amountMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    }).format(amountMinor / 100);
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${currency}`;
  }
}

export function formatBillingDate(value?: string | null): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function mapInvoiceItems(invoices: ServerInvoice[]): InvoiceItem[] {
  return invoices.map((invoice) => ({
    id: invoice.id,
    date: formatBillingDate(invoice.date) ?? invoice.date,
    amount: formatMinor(invoice.amountMinor, invoice.currency),
    status: invoice.status,
    invoiceUrl: invoice.invoiceUrl ?? undefined,
    description: invoice.description,
  }));
}

export function refundStatusLabel(payment: BillingPayment): string | null {
  if (payment.refundStatus === 'full') return 'Refunded';
  if (payment.refundStatus === 'partial') return 'Partially refunded';
  return null;
}

/**
 * Starts a Dodo checkout session on the server and opens the hosted checkout.
 * The client sends only a plan slug and a method choice; product IDs, prices,
 * credits and payment verification all stay server-side.
 */
export async function startCheckout(plan: string, method: CheckoutMethod): Promise<void> {
  const { checkoutUrl } = await callFunction<{ checkoutUrl: string }>('create-checkout', {
    method: 'POST',
    body: JSON.stringify({ plan, method }),
  });
  if (!checkoutUrl) throw new BillingError('Checkout did not return a link.');
  await openExternal(checkoutUrl);
}

export function fetchBillingManagement(): Promise<SubscriptionManagement> {
  return callFunction<SubscriptionManagement>('manage-subscription');
}

export function fetchBillingHistory(): Promise<BillingHistory> {
  return callFunction<BillingHistory>('manage-subscription?view=history');
}

export function cancelPlan(plan: string, idempotencyKey = newIdempotencyKey()) {
  return callFunction<SubscriptionReceipt>('manage-subscription', {
    method: 'POST',
    body: JSON.stringify({ action: 'cancel', plan, idempotencyKey }),
  });
}

export function resumePlan(plan: string, idempotencyKey = newIdempotencyKey()) {
  return callFunction<SubscriptionReceipt>('manage-subscription', {
    method: 'POST',
    body: JSON.stringify({ action: 'resume', plan, idempotencyKey }),
  });
}

export function refundPayment(input: {
  paymentId: string;
  amountMinor?: number;
  reason?: string;
  idempotencyKey?: string;
}) {
  return callFunction<RefundReceipt>('manage-subscription', {
    method: 'POST',
    body: JSON.stringify({
      action: 'refund',
      paymentId: input.paymentId,
      amountMinor: input.amountMinor,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
    }),
  });
}

export async function openBillingPortal(): Promise<void> {
  const { url } = await callFunction<{ url: string }>('manage-subscription', {
    method: 'POST',
    body: JSON.stringify({ action: 'portal' }),
  });
  if (!url) throw new BillingError('Billing portal did not return a link.');
  await openExternal(url);
}
