import { useCallback, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '@/lib/query-client';
import {
  clearAccountUsage,
  fetchProjectUsage,
  fetchUsageSummary,
  runUsageOperation,
  scheduleUsageInvalidation,
  usageKeys,
  type UsageReceipt,
  type UsageSummary,
} from '@/lib/usage-api';
import { useAuthStore } from '@/stores/auth';

/**
 * Account-level usage summary. Shared across all components and projects;
 * displays cached data immediately and refreshes stale data in the background.
 * Never authoritative for spending.
 */
export function useUsageSummary() {
  const accountId = useAuthStore((state) => state.session?.user.id ?? null);
  const query = useQuery<UsageReceipt>({
    queryKey: usageKeys(accountId ?? 'anonymous').summary,
    queryFn: () => fetchUsageSummary(accountId as string),
    enabled: Boolean(accountId),
    staleTime: 15_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });

  useEffect(() => {
    if (!accountId) return;
    const unsubscribe = useAuthStore.subscribe((state, previous) => {
      if (previous.session && !state.session) clearAccountUsage(accountId);
    });
    return unsubscribe;
  }, [accountId]);

  return {
    ...query,
    summary: query.data?.usage_summary as UsageSummary | undefined,
    invalidate: () => accountId && scheduleUsageInvalidation(accountId),
  };
}

/** Project attribution is loaded only when explicitly requested. */
export function useProjectUsage(projectId: string | null) {
  const accountId = useAuthStore((state) => state.session?.user.id ?? null);
  return useQuery<UsageReceipt>({
    queryKey: usageKeys(accountId ?? 'anonymous').project(projectId ?? ''),
    queryFn: () => fetchProjectUsage(accountId as string, projectId as string),
    enabled: Boolean(accountId && projectId),
    staleTime: 15_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });
}

/** Thin operation client that updates the cache from server-returned receipts. */
export function useCloudOperation() {
  const accountId = useAuthStore((state) => state.session?.user.id ?? null);
  const run = useCallback((operation: Record<string, unknown>) => {
    if (!accountId) return Promise.resolve({ error: 'Sign in to continue.' });
    return runUsageOperation(accountId, { account_id: accountId, ...operation }, queryClient);
  }, [accountId]);

  return {
    reserve: (args: Record<string, unknown>) => run({ operation: 'reserve', ...args }),
    settle: (args: Record<string, unknown>) => run({ operation: 'settle', ...args }),
    release: (args: Record<string, unknown>) => run({ operation: 'release', ...args }),
  };
}
