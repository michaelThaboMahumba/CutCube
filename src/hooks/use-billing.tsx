import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  BillingError,
  cancelPlan,
  mapUsageSummary,
  startCheckout,
  type BillingSummary,
} from '@/lib/billing-api';
import type { CheckoutMethod } from '@/lib/billingsdk-config';
import { isSupabaseConfigured } from '@/lib/supabase';
import { scheduleUsageInvalidation } from '@/lib/usage-api';
import { useAuthStore } from '@/stores/auth';
import { useUsageSummary } from '@/hooks/use-usage';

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

function useRefreshBilling() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  return () => {
    if (!userId) {
      queryClient.clear();
      return;
    }
    scheduleUsageInvalidation(userId, queryClient);
  };
}

export function useStartCheckout() {
  const refresh = useRefreshBilling();
  return useMutation<void, BillingError, { plan: string; method: CheckoutMethod }>({
    mutationFn: ({ plan, method }) => startCheckout(plan, method),
    onSuccess: refresh,
  });
}

export function useCancelPlan() {
  const refresh = useRefreshBilling();
  return useMutation<void, BillingError, string>({
    mutationFn: (plan) => cancelPlan(plan),
    onSuccess: refresh,
  });
}
