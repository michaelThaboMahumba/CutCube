export type Plan = 'free' | 'creator' | 'studio';
export type Feature = 'cloud_ai' | 'voiceover';

export interface Env {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_DB_URL?: string;
  DODO_PAYMENTS_API_KEY?: string;
  DODO_PAYMENTS_WEBHOOK_KEY?: string;
  DODO_PAYMENTS_ENVIRONMENT?: string;
  DODO_PRODUCT_PLAN_MAP?: string;
  CUTCUBE_CHECKOUT_RETURN_URL?: string;
  OUTBOX_CONSUMER_URL?: string;
}

export function readEnv(): Env {
  return Deno.env.toObject() as Env;
}

/** Default to test_mode so an unset variable can never select live mode. */
export function dodoEnvironment(env: Env): 'test_mode' | 'live_mode' {
  return env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'live_mode' : 'test_mode';
}

const VALID_PLANS: readonly Plan[] = ['free', 'creator', 'studio'];

export function productPlanMap(env: Env): Record<string, Plan> {
  if (!env.DODO_PRODUCT_PLAN_MAP) return {};
  const parsed: unknown = JSON.parse(env.DODO_PRODUCT_PLAN_MAP);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('DODO_PRODUCT_PLAN_MAP must be a JSON object');
  }
  const map: Record<string, Plan> = {};
  for (const [productId, plan] of Object.entries(parsed as Record<string, unknown>)) {
    if (plan === 'free' || VALID_PLANS.includes(plan as Plan)) {
      map[productId] = plan as Plan;
    }
  }
  return map;
}
