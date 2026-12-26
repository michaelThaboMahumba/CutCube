import { authenticateRequest } from '../_shared/auth.ts';
import { createSqlClient, createSqlRepo, type SqlRepo } from '../_shared/db.ts';
import { type Env, readEnv } from '../_shared/env.ts';
import { corsHeaders, errorResponse, isPreflight } from '../_shared/http.ts';

export interface UsageGateDeps {
  env: Env;
  repo: SqlRepo;
  fetchImpl?: typeof fetch;
}

function respond(result: Record<string, unknown>, req: Request): Response {
  const status = typeof result.http_status === 'number' ? result.http_status : 200;
  const headers: Record<string, string> = {};
  if (typeof result.retry_after_seconds === 'number' && result.retry_after_seconds > 0) {
    headers['Retry-After'] = String(result.retry_after_seconds);
  }
  return new Response(JSON.stringify(result), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(req), ...headers },
  });
}

export async function handle(req: Request, deps: UsageGateDeps): Promise<Response> {
  if (isPreflight(req)) return new Response(null, { status: 204, headers: corsHeaders(req) });

  const auth = await authenticateRequest(req, deps.env, deps.fetchImpl);
  if (!auth.ok) {
    return errorResponse(
      auth.reason === 'misconfigured' ? 'Usage tracking is not configured' : 'Sign in to continue',
      auth.reason === 'misconfigured' ? 503 : 401,
      req,
    );
  }
  const accountId = auth.user.id;

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const projectId = url.searchParams.get('projectId');
    return respond(
      projectId
        ? await deps.repo.getProjectUsage(accountId, projectId)
        : await deps.repo.getUsageSummary(accountId),
      req,
    );
  }
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, req);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const op = body?.operation;
  if (typeof op !== 'string') return errorResponse('Missing operation', 400, req);

  try {
    let result: Record<string, unknown>;
    switch (op) {
      case 'check_entitlement':
        result = await deps.repo.checkEntitlement(
          accountId,
          String(body?.service ?? ''),
          Number(body?.requested_quantity ?? 1),
        );
        break;
      case 'rate_limit_status':
        result = await deps.repo.checkRateLimitStatus(accountId, String(body?.service ?? ''));
        break;
      case 'reserve':
        result = await deps.repo.reserveUsage({
          accountId,
          requestId: String(body?.request_id ?? ''),
          idempotencyKey: String(body?.idempotency_key ?? ''),
          projectId: typeof body?.project_id === 'string' ? body.project_id : null,
          service: String(body?.service ?? ''),
          requestedQuantity: Number(body?.requested_quantity ?? 0),
          provider: typeof body?.provider === 'string' ? body.provider : null,
          model: typeof body?.model === 'string' ? body.model : null,
          inputTokens: typeof body?.input_tokens === 'number' ? body.input_tokens : null,
          outputTokens: typeof body?.output_tokens === 'number' ? body.output_tokens : null,
        });
        break;
      case 'settle':
        result = await deps.repo.settleUsage({
          accountId,
          requestId: String(body?.request_id ?? ''),
          idempotencyKey: String(body?.idempotency_key ?? ''),
          actualQuantity: typeof body?.actual_quantity === 'number' ? body.actual_quantity : null,
          providerCostUsd: Number(body?.provider_cost_usd ?? 0),
          provider: typeof body?.provider === 'string' ? body.provider : null,
          model: typeof body?.model === 'string' ? body.model : null,
          inputTokens: typeof body?.input_tokens === 'number' ? body.input_tokens : null,
          outputTokens: typeof body?.output_tokens === 'number' ? body.output_tokens : null,
          providerReportedUsage: typeof body?.provider_reported_usage === 'object'
            ? (body.provider_reported_usage as Record<string, unknown>)
            : null,
        });
        break;
      case 'release':
        result = await deps.repo.releaseUsage({
          accountId,
          requestId: String(body?.request_id ?? ''),
          idempotencyKey: String(body?.idempotency_key ?? ''),
          reason: typeof body?.reason === 'string' ? body.reason : null,
        });
        break;
      case 'reverse':
        result = await deps.repo.reverseUsage({
          accountId,
          settlementEntryId: String(body?.settlement_entry_id ?? ''),
          idempotencyKey: String(body?.idempotency_key ?? ''),
          fraction: typeof body?.fraction === 'number' ? body.fraction : 1,
          reason: typeof body?.reason === 'string' ? body.reason : null,
        });
        break;
      case 'record_provider_cost':
        result = await deps.repo.recordProviderCost({
          accountId,
          settlementEntryId: String(body?.settlement_entry_id ?? ''),
          idempotencyKey: String(body?.idempotency_key ?? ''),
          providerCostRecordId: String(body?.provider_cost_record_id ?? ''),
          deltaUsd: Number(body?.delta_usd ?? 0),
        });
        break;
      default:
        return errorResponse('Unknown operation', 400, req);
    }
    return respond(result, req);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      message.includes('IDEMPOTENCY_CONFLICT') || message.includes('REVERSAL_EXCEEDS_SETTLEMENT')
    ) {
      return errorResponse(message, 409, req);
    }
    console.error('SQL billing operation failed', error);
    return errorResponse('Billing operation failed', 500, req);
  }
}

if (import.meta.main) {
  const env = readEnv();
  const dbUrl = env.SUPABASE_DB_URL;
  if (!dbUrl) throw new Error('SUPABASE_DB_URL is required by usage-gate');
  Deno.serve((req) => handle(req, { env, repo: createSqlRepo(createSqlClient(dbUrl)) }));
}
