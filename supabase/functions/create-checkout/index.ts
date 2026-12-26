import DodoPayments from 'dodopayments';
import { authenticateRequest } from '../_shared/auth.ts';
import { createSqlClient, createSqlRepo, type SqlRepo } from '../_shared/db.ts';
import { dodoEnvironment, type Env, readEnv } from '../_shared/env.ts';
import { corsHeaders, errorResponse, isPreflight, json } from '../_shared/http.ts';

export interface CheckoutDeps {
  env: Env;
  repo: SqlRepo;
  createDodoClient?: (env: Env) => DodoPayments;
  fetchImpl?: typeof fetch;
}

export async function handle(req: Request, deps: CheckoutDeps): Promise<Response> {
  if (isPreflight(req)) return new Response(null, { status: 204, headers: corsHeaders(req) });

  const auth = await authenticateRequest(req, deps.env, deps.fetchImpl);
  if (!auth.ok) {
    return errorResponse(
      auth.reason === 'misconfigured' ? 'Billing is not configured' : 'Sign in to continue',
      auth.reason === 'misconfigured' ? 503 : 401,
      req,
    );
  }
  if (!deps.env.DODO_PAYMENTS_API_KEY) return errorResponse('Billing is not configured', 503, req);
  if (auth.user.is_anonymous || !auth.user.email) {
    return errorResponse('Add your email before subscribing', 400, req);
  }

  const body = (await req.json().catch(() => null)) as { plan?: unknown } | null;
  const plan = body?.plan;
  if (plan !== 'go' && plan !== 'pro' && plan !== 'zen') {
    return errorResponse('Choose Go, Pro or Zen credits', 400, req);
  }

  // Product IDs come from SQL configuration tables, never from the client.
  const productId = plan === 'zen'
    ? await deps.repo.zenTopupProduct()
    : await deps.repo.productForPlan(plan);
  if (!productId) return errorResponse('This option is not available yet', 400, req);

  const customerId = await deps.repo.customerIdForUser(auth.user.id);
  const dodo = deps.createDodoClient ? deps.createDodoClient(deps.env) : new DodoPayments({
    bearerToken: deps.env.DODO_PAYMENTS_API_KEY,
    webhookKey: deps.env.DODO_PAYMENTS_WEBHOOK_KEY ?? '',
    environment: dodoEnvironment(deps.env),
  });

  try {
    const session = await dodo.checkoutSessions.create({
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer: customerId ? { customer_id: customerId } : { email: auth.user.email },
      metadata: { app_user_id: auth.user.id },
      return_url: deps.env.CUTCUBE_CHECKOUT_RETURN_URL ?? 'https://cutcube.app/billing/return',
    });
    return json({ checkoutUrl: session.checkout_url }, 200, req);
  } catch (error) {
    console.error('Could not create checkout session', error);
    return errorResponse('Could not start checkout', 502, req);
  }
}

if (import.meta.main) {
  const env = readEnv();
  const dbUrl = env.SUPABASE_DB_URL;
  if (!dbUrl) throw new Error('SUPABASE_DB_URL is required by create-checkout');
  Deno.serve((req) => handle(req, { env, repo: createSqlRepo(createSqlClient(dbUrl)) }));
}
