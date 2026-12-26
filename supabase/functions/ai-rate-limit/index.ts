import { authenticateRequest } from '../_shared/auth.ts';
import { createSqlClient, createSqlRepo, type SqlRepo } from '../_shared/db.ts';
import { type Env, readEnv } from '../_shared/env.ts';
import { errorResponse, isPreflight, json } from '../_shared/http.ts';

/**
 * Non-authorizing status endpoint. Request and concurrency limits are enforced
 * atomically inside private.reserve_usage(); this endpoint only reports the
 * account's current rate-limit policy for UI display.
 */
export interface RateLimitDeps {
  env: Env;
  repo: SqlRepo;
  fetchImpl?: typeof fetch;
}

export async function handle(req: Request, deps: RateLimitDeps): Promise<Response> {
  if (isPreflight(req)) return new Response(null, { status: 204 });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req);

  const auth = await authenticateRequest(req, deps.env, deps.fetchImpl);
  if (!auth.ok) {
    return errorResponse(
      auth.reason === 'misconfigured' ? 'Rate limiting is not configured' : 'Sign in to continue',
      auth.reason === 'misconfigured' ? 503 : 401,
      req,
    );
  }
  const body = (await req.json().catch(() => null)) as { service?: unknown } | null;
  if (typeof body?.service !== 'string') return errorResponse('Missing service', 400, req);
  return json(await deps.repo.checkRateLimitStatus(auth.user.id, body.service), 200, req);
}

if (import.meta.main) {
  const env = readEnv();
  const dbUrl = env.SUPABASE_DB_URL;
  if (!dbUrl) throw new Error('SUPABASE_DB_URL is required by ai-rate-limit');
  Deno.serve((req) => handle(req, { env, repo: createSqlRepo(createSqlClient(dbUrl)) }));
}
