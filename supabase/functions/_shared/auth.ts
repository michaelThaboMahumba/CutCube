import type { Env } from './env.ts';

export interface AuthUser {
  id: string;
  email?: string;
  is_anonymous?: boolean;
}

export type AuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: 'unauthenticated' | 'misconfigured' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Verify the caller's JWT with Supabase Auth before any server-side write. */
export async function authenticateRequest(
  req: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<AuthResult> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return { ok: false, reason: 'misconfigured' };
  }
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || match[1].split('.').length !== 3) {
    return { ok: false, reason: 'unauthenticated' };
  }

  try {
    const response = await fetchImpl(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${match[1]}`,
        apikey: env.SUPABASE_ANON_KEY,
      },
    });
    if (!response.ok) return { ok: false, reason: 'unauthenticated' };
    const data = (await response.json()) as Record<string, unknown>;
    if (typeof data.id !== 'string' || !UUID.test(data.id)) {
      return { ok: false, reason: 'unauthenticated' };
    }
    return {
      ok: true,
      user: {
        id: data.id,
        email: typeof data.email === 'string' ? data.email : undefined,
        is_anonymous: data.is_anonymous === true,
      },
    };
  } catch {
    return { ok: false, reason: 'unauthenticated' };
  }
}
