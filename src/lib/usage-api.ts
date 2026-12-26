import type { QueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import { queryClient as defaultQueryClient } from '@/lib/query-client';

export interface ServiceUsage {
  service: string;
  unit: string;
  display_unit: string;
  allowance: number;
  consumed: number;
  reserved: number;
  available: number;
  max_operation_quantity: number;
  overage_to_zen: boolean;
  customer_overage_enabled: boolean;
}

export interface UsageSummary {
  account_id: string;
  account_version: number;
  config_version: number;
  subscription: {
    plan: 'none' | 'go' | 'pro';
    entitled: boolean;
    status: string;
    period_start: string | null;
    period_end: string | null;
  };
  payment_sources: {
    subscription_allowance: boolean;
    zen_wallet: boolean;
  };
  zen: {
    currency: string;
    balance_credits: number;
    reserved_credits: number;
    available_credits: number;
  };
  period: { id: string; start: string; end: string; source: string };
  services: ServiceUsage[];
  http_status?: number;
}

export interface UsageReceipt {
  allowed?: boolean;
  code?: string;
  error?: string;
  http_status?: number;
  usage_summary?: UsageSummary;
  [key: string]: unknown;
}

export function usageKeys(accountId: string) {
  return {
    summary: ['account', accountId, 'usage', 'summary'] as const,
    project: (projectId: string) => ['account', accountId, 'usage', 'project', projectId] as const,
  };
}

async function callUsageGate(
  path: string,
  init: RequestInit = {},
): Promise<UsageReceipt> {
  const supabase = await getSupabase();
  if (!supabase) throw new Error('Account services are not available in this build.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in to continue.');
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) throw new Error('Account services are not available in this build.');

  const response = await fetch(`${url.replace(/\/$/, '')}/functions/v1/${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      ...(init.headers ?? {}),
    },
  });
  const body = (await response.json().catch(() => ({}))) as UsageReceipt;
  if (!response.ok && body.code !== 'USAGE_LIMIT_REACHED' && body.code !== 'OVERAGE_NOT_AUTHORIZED') {
    throw new Error(body.error ?? 'Could not reach account services.');
  }
  return body;
}

export function fetchUsageSummary(_accountId: string): Promise<UsageReceipt> {
  return callUsageGate('usage-gate');
}

export function fetchProjectUsage(_accountId: string, projectId: string): Promise<UsageReceipt> {
  return callUsageGate(`usage-gate?projectId=${encodeURIComponent(projectId)}`);
}

export function runUsageOperation(
  accountId: string,
  operation: Record<string, unknown>,
  client: QueryClient = defaultQueryClient,
): Promise<UsageReceipt> {
  return callUsageGate('usage-gate', {
    method: 'POST',
    body: JSON.stringify(operation),
  }).then((receipt) => {
    if (receipt.usage_summary) {
      client.setQueryData(usageKeys(accountId).summary, receipt.usage_summary);
    }
    return receipt;
  });
}

let invalidationTimer: number | undefined;

/** Debounced invalidation from billing events; marks stale without polling. */
export function scheduleUsageInvalidation(
  accountId: string,
  client: QueryClient = defaultQueryClient,
): void {
  if (invalidationTimer !== undefined) window.clearTimeout(invalidationTimer);
  invalidationTimer = window.setTimeout(() => {
    invalidationTimer = undefined;
    void client.invalidateQueries({ queryKey: ['account', accountId, 'usage'], refetchType: 'none' });
  }, 300);
}

/** Clear all account-specific cached data on sign-out. */
export function clearAccountUsage(
  accountId: string,
  client: QueryClient = defaultQueryClient,
): void {
  if (invalidationTimer !== undefined) {
    window.clearTimeout(invalidationTimer);
    invalidationTimer = undefined;
  }
  void client.cancelQueries({ queryKey: ['account', accountId] });
  client.removeQueries({ queryKey: ['account', accountId] });
}
