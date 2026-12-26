import DodoPayments from 'dodopayments';
import type { SqlRepo } from './db.ts';
import { dodoEnvironment, type Env } from './env.ts';

export interface ManagementDeps {
  env: Env;
  repo: SqlRepo;
  createDodoClient?: (env: Env) => DodoPayments;
  fetchImpl?: typeof fetch;
}

export function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function dodoClient(env: Env, deps: ManagementDeps): DodoPayments {
  if (deps.createDodoClient) return deps.createDodoClient(env);
  return new DodoPayments({
    bearerToken: env.DODO_PAYMENTS_API_KEY ?? '',
    webhookKey: env.DODO_PAYMENTS_WEBHOOK_KEY ?? '',
    environment: dodoEnvironment(env),
  });
}

export async function managementAccount(accountId: string, repo: SqlRepo) {
  const management = await repo.getSubscriptionManagement(accountId);
  const stored = typeof management.dodo_customer_id === 'string' && management.dodo_customer_id;
  const customerId = stored || (await repo.customerIdForUser(accountId));
  return { management, customerId: customerId || null };
}

export async function replayIfPresent(
  deps: ManagementDeps,
  accountId: string,
  action: string,
  key: string,
  fingerprint: string,
): Promise<Record<string, unknown> | null> {
  const record = await deps.repo.getManagementAction(accountId, action, key);
  if (record.found !== true) return null;
  if (record.fingerprint !== fingerprint) {
    throw new Error('IDEMPOTENCY_CONFLICT');
  }
  return (record.receipt ?? {}) as Record<string, unknown>;
}
