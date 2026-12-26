import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useUsageSummary } from '@/hooks/use-usage';
import {
  BillingError,
  type BillingHistory,
  type BillingSummary,
  cancelPlan,
  fetchBillingHistory,
  fetchBillingManagement,
  mapUsageSummary,
  openBillingPortal,
  type RefundReceipt,
  refundPayment,
  resumePlan,
  type SubscriptionManagement,
  type SubscriptionReceipt,
  startCheckout,
} from '@/lib/billing-api';
import type { CheckoutMethod } from '@/lib/billingsdk-config';
import { isSupabaseConfigured } from '@/lib/supabase';
import { scheduleUsageInvalidation, usageKeys } from '@/lib/usage-api';
import { useAuthStore } from '@/stores/auth';

function billingKey(userId: string, part: 'management' | 'history') {
  return ['account', userId, 'billing', part] as const;
}

const queryOptions = {
  staleTime: 15_000,
  gcTime: 5 * 60_000,
  refetchOnWindowFocus: false,
  retry: false,
} as const;

/** Reads the shared account usage cache; never computes entitlements locally. */
export function useBillingSummary(): {
  isPending: boolean;
  isError: boolean;
  error?: BillingError;
  data?: BillingSummary;
} {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const query = useUsageSummary();
  const data = useMemo(
    () => (query.summary ? mapUsageSummary(query.summary) : undefined),
    [query.summary],
  );
  const error = query.error
    ? new BillingError(query.error.message, (query.error as { status?: number }).status)
    : undefined;

  return {
    isPending: isSupabaseConfigured && Boolean(userId) && query.isPending,
    isError: query.isError,
    error,
    data,
  };
}

export function useBillingManagement() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  return useQuery<SubscriptionManagement, BillingError>({
    queryKey: userId
      ? billingKey(userId, 'management')
      : ['account', 'anonymous', 'billing', 'management'],
    queryFn: fetchBillingManagement,
    enabled: isSupabaseConfigured && Boolean(userId),
    ...queryOptions,
  });
}

export function useBillingHistory() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  return useQuery<BillingHistory, BillingError>({
    queryKey: userId
      ? billingKey(userId, 'history')
      : ['account', 'anonymous', 'billing', 'history'],
    queryFn: fetchBillingHistory,
    enabled: isSupabaseConfigured && Boolean(userId),
    ...queryOptions,
  });
}

function useRefreshBilling() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  return (options?: { history?: boolean; schedule?: boolean }) => {
    if (!userId) {
      queryClient.clear();
      return;
    }
    void queryClient.invalidateQueries({ queryKey: usageKeys(userId).summary });
    void queryClient.invalidateQueries({ queryKey: ['account', userId, 'billing'] });
    if (options?.schedule) scheduleUsageInvalidation(userId, queryClient);
  };
}

export function useStartCheckout() {
  const refresh = useRefreshBilling();
  return useMutation<void, BillingError, { plan: string; method: CheckoutMethod }>({
    mutationFn: ({ plan, method }) => startCheckout(plan, method),
    onSuccess: () => refresh({ schedule: true }),
  });
}

export function useCancelPlan() {
  const refresh = useRefreshBilling();
  return useMutation<SubscriptionReceipt, BillingError, string>({
    mutationFn: (plan) => cancelPlan(plan),
    onSuccess: () => refresh(),
  });
}

export function useResumePlan() {
  const refresh = useRefreshBilling();
  return useMutation<SubscriptionReceipt, BillingError, string>({
    mutationFn: (plan) => resumePlan(plan),
    onSuccess: () => refresh(),
  });
}

export function useRefundPayment() {
  const refresh = useRefreshBilling();
  return useMutation<
    RefundReceipt,
    BillingError,
    { paymentId: string; amountMinor?: number; reason?: string }
  >({
    mutationFn: (input) => refundPayment(input),
    onSuccess: () => refresh(),
  });
}

export function useOpenBillingPortal() {
  return useMutation<void, BillingError, void>({
    mutationFn: () => openBillingPortal(),
  });
}
