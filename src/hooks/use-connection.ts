import { useEffect, useState } from 'react';

export type ConnectionState = 'online' | 'slow' | 'ai-unreachable' | 'offline';

export interface ServiceStatus {
  id: string;
  name: string;
  state: 'ok' | 'slow' | 'down' | 'unavailable';
  latencyMs: number | null;
  detail?: string;
}

export interface ConnectionInfo {
  state: ConnectionState;
  services: ServiceStatus[];
  checkedAt: number | null;
}

const initialState: ConnectionInfo = {
  state: 'ai-unreachable',
  services: [],
  checkedAt: null,
};

async function ping(url: string, apiKey: string) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/auth/v1/health`, {
      signal: controller.signal,
      headers: apiKey ? { apikey: apiKey } : undefined,
    });
    if (!response.ok) throw new Error(String(response.status));
    return Math.round(performance.now() - started);
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Checks whether the device is online and whether CutCube's cloud services are
 * actually reachable. Reflections real results only; no made-up values.
 */
export function useConnection(): ConnectionInfo {
  const [info, setInfo] = useState<ConnectionInfo>(initialState);

  useEffect(() => {
    let disposed = false;

    const check = async () => {
      const device: ServiceStatus = {
        id: 'device',
        name: 'This device',
        state: 'ok',
        latencyMs: null,
      };
      const local: ServiceStatus = {
        id: 'local',
        name: 'Local editing',
        state: 'ok',
        latencyMs: null,
        detail: 'Always available',
      };

      if (!navigator.onLine) {
        if (disposed) return;
        setInfo({
          state: 'offline',
          checkedAt: Date.now(),
          services: [
            device,
            { id: 'account', name: 'CutCube account', state: 'down', latencyMs: null, detail: 'Offline' },
            { id: 'ai', name: 'Cloud AI', state: 'down', latencyMs: null, detail: 'Offline' },
            local,
          ],
        });
        return;
      }

      const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
      const apiKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';

      if (!url) {
        if (disposed) return;
        setInfo({
          state: 'ai-unreachable',
          checkedAt: Date.now(),
          services: [
            device,
            {
              id: 'account',
              name: 'CutCube account',
              state: 'unavailable',
              latencyMs: null,
              detail: 'Not set up',
            },
            { id: 'ai', name: 'Cloud AI', state: 'down', latencyMs: null, detail: 'Not available' },
            local,
          ],
        });
        return;
      }

      try {
        const latencyMs = await ping(url, apiKey);
        if (disposed) return;
        setInfo({
          state: latencyMs > 1500 ? 'slow' : 'online',
          checkedAt: Date.now(),
          services: [
            device,
            {
              id: 'account',
              name: 'CutCube account',
              state: latencyMs > 1500 ? 'slow' : 'ok',
              latencyMs,
            },
            {
              id: 'ai',
              name: 'Cloud AI',
              state: latencyMs > 1500 ? 'slow' : 'ok',
              latencyMs,
              detail: 'Service reachable',
            },
            local,
          ],
        });
      } catch {
        if (disposed) return;
        setInfo({
          state: 'ai-unreachable',
          checkedAt: Date.now(),
          services: [
            device,
            { id: 'account', name: 'CutCube account', state: 'down', latencyMs: null, detail: 'No response' },
            { id: 'ai', name: 'Cloud AI', state: 'down', latencyMs: null, detail: 'No response' },
            local,
          ],
        });
      }
    };

    void check();
    const timer = window.setInterval(() => void check(), 30_000);
    const onNetworkChange = () => void check();
    window.addEventListener('online', onNetworkChange);
    window.addEventListener('offline', onNetworkChange);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('online', onNetworkChange);
      window.removeEventListener('offline', onNetworkChange);
    };
  }, []);

  return info;
}
