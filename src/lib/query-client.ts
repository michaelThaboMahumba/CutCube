import { QueryClient } from '@tanstack/react-query';

/**
 * One shared, account-level cache for the desktop app. Usage reads are cheap
 * display data; they never authorize spending (PostgreSQL does that).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: true,
      refetchInterval: false,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  },
});
