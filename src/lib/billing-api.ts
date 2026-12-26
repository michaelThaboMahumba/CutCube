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

export async function cancelPlan(plan: string): Promise<void> {
  await callFunction('manage-subscription', {
    method: 'POST',
    body: JSON.stringify({ action: 'cancel', plan }),
  });
}
