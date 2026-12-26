import { Pool } from '@db/postgres';

export interface SqlClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

/**
 * Direct Postgres transport for Supabase Edge Functions. Every statement runs
 * in a transaction under the restricted NOLOGIN role `cutcube_billing`, assumed
 * via SET LOCAL ROLE from the SUPABASE_DB_URL login. Client roles have no
 * access to the private schema.
 */
export function createSqlClient(connectionString: string): SqlClient {
  const pool = new Pool(connectionString, 1, true);
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const client = await pool.connect();
      try {
        await client.queryArray('begin');
        await client.queryArray('set local role cutcube_billing');
        const result = await client.queryObject(sql, params);
        await client.queryArray('commit');
        return result.rows.map((row) => {
          const clean: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
            if (key !== '_') clean[key] = value;
          }
          return clean as T;
        });
      } catch (error) {
        try {
          await client.queryArray('rollback');
        } catch { /* ignore */ }
        throw error;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export interface SqlRepo {
  getUsageSummary(accountId: string): Promise<Record<string, unknown>>;
  checkEntitlement(
    accountId: string,
    service: string,
    quantity: number,
  ): Promise<Record<string, unknown>>;
  checkRateLimitStatus(accountId: string, service: string): Promise<Record<string, unknown>>;
  getProjectUsage(
    accountId: string,
    projectId: string,
    periodId?: string | null,
  ): Promise<Record<string, unknown>>;
  reserveUsage(args: ReserveArgs): Promise<Record<string, unknown>>;
  settleUsage(args: SettleArgs): Promise<Record<string, unknown>>;
  releaseUsage(args: ReleaseArgs): Promise<Record<string, unknown>>;
  reverseUsage(args: ReverseArgs): Promise<Record<string, unknown>>;
  recordProviderCost(args: ProviderCostArgs): Promise<Record<string, unknown>>;
  applyBillingEvent(args: BillingEventArgs): Promise<Record<string, unknown>>;
  applyZenTopup(args: ZenTopupArgs): Promise<Record<string, unknown>>;
  productForPlan(plan: string): Promise<string | null>;
  zenTopupProduct(): Promise<string | null>;
  zenProductActive(productId: string): Promise<boolean>;
  customerIdForUser(accountId: string): Promise<string | null>;
  claimOutboxBatch(limit: number): Promise<OutboxEvent[]>;
  completeOutboxEvent(id: number): Promise<void>;
  failOutboxEvent(id: number, nextAttemptAt: string, error: string): Promise<void>;
}

export interface OutboxEvent {
  id: string;
  event_id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  attempts: number;
}

export interface ReserveArgs {
  accountId: string;
  requestId: string;
  idempotencyKey: string;
  projectId?: string | null;
  service: string;
  requestedQuantity: number;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
}

export interface SettleArgs {
  accountId: string;
  requestId: string;
  idempotencyKey: string;
  actualQuantity: number | null;
  providerCostUsd?: number;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  providerReportedUsage?: Record<string, unknown> | null;
}

export interface ReleaseArgs {
  accountId: string;
  requestId: string;
  idempotencyKey: string;
  reason?: string | null;
}

export interface ReverseArgs {
  accountId: string;
  settlementEntryId: string | number;
  idempotencyKey: string;
  fraction?: number;
  reason?: string | null;
}

export interface ProviderCostArgs {
  accountId: string;
  settlementEntryId: string | number;
  idempotencyKey: string;
  providerCostRecordId: string | number;
  deltaUsd: number;
}

export interface BillingEventArgs {
  webhookId: string;
  eventType: string;
  eventTimestamp: string | null;
  payload: Record<string, unknown>;
  metadataUserId: string | null;
  dodoCustomerId: string | null;
  dodoSubscriptionId: string | null;
  productId: string | null;
  statusFromPayload: string | null;
  nextBillingDate: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  pastDueEndsAt: string | null;
  cancelAtNextBillingDate: boolean;
}

export interface ZenTopupArgs {
  webhookId: string;
  eventType: string;
  eventTimestamp: string | null;
  payload: Record<string, unknown>;
  metadataUserId: string | null;
  dodoCustomerId: string | null;
  dodoPaymentId: string;
  dodoProductId: string;
  totalAmountMinorUnits: number;
  currency: string;
  idempotencyKey: string;
}

function parseJson(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') return JSON.parse(value) as Record<string, unknown>;
  return (value ?? {}) as Record<string, unknown>;
}

async function callRpc(
  sql: SqlClient,
  fn: string,
  params: unknown[],
): Promise<Record<string, unknown>> {
  const rows = await sql.query<{ result: unknown }>(
    `select private.${fn}(${params.map((_, i) => `$${i + 1}`).join(', ')}) as result`,
    params,
  );
  return parseJson(rows[0]?.result);
}

export function createSqlRepo(sql: SqlClient): SqlRepo {
  return {
    getUsageSummary: (accountId) => callRpc(sql, 'get_usage_summary', [accountId]),
    checkEntitlement: (accountId, service, quantity) =>
      callRpc(sql, 'check_entitlement', [accountId, service, quantity]),
    checkRateLimitStatus: (accountId, service) =>
      callRpc(sql, 'check_rate_limit_status', [accountId, service]),
    getProjectUsage: (accountId, projectId, periodId = null) =>
      callRpc(sql, 'get_project_usage', [accountId, projectId, periodId]),
    reserveUsage: (a) =>
      callRpc(sql, 'reserve_usage', [
        a.accountId,
        a.requestId,
        a.idempotencyKey,
        a.projectId ?? null,
        a.service,
        a.requestedQuantity,
        a.provider ?? null,
        a.model ?? null,
        a.inputTokens ?? null,
        a.outputTokens ?? null,
      ]),
    settleUsage: (a) =>
      callRpc(sql, 'settle_usage', [
        a.accountId,
        a.requestId,
        a.idempotencyKey,
        a.actualQuantity,
        a.providerCostUsd ?? 0,
        a.provider ?? null,
        a.model ?? null,
        a.inputTokens ?? null,
        a.outputTokens ?? null,
        a.providerReportedUsage ?? null,
      ]),
    releaseUsage: (a) =>
      callRpc(sql, 'release_usage', [
        a.accountId,
        a.requestId,
        a.idempotencyKey,
        a.reason ?? null,
      ]),
    reverseUsage: (a) =>
      callRpc(sql, 'reverse_usage', [
        a.accountId,
        a.settlementEntryId,
        a.idempotencyKey,
        a.fraction ?? 1,
        a.reason ?? null,
      ]),
    recordProviderCost: (a) =>
      callRpc(sql, 'record_provider_cost', [
        a.accountId,
        a.settlementEntryId,
        a.idempotencyKey,
        a.providerCostRecordId,
        a.deltaUsd,
      ]),
    applyBillingEvent: (a) =>
      callRpc(sql, 'apply_billing_event', [
        a.webhookId,
        a.eventType,
        a.eventTimestamp,
        JSON.stringify(a.payload),
        a.metadataUserId,
        a.dodoCustomerId,
        a.dodoSubscriptionId,
        a.productId,
        a.statusFromPayload,
        a.nextBillingDate,
        a.currentPeriodStart,
        a.currentPeriodEnd,
        a.pastDueEndsAt,
        a.cancelAtNextBillingDate,
      ]),
    applyZenTopup: (a) =>
      callRpc(sql, 'apply_zen_topup', [
        a.webhookId,
        a.eventType,
        a.eventTimestamp,
        JSON.stringify(a.payload),
        a.metadataUserId,
        a.dodoCustomerId,
        a.dodoPaymentId,
        a.dodoProductId,
        a.totalAmountMinorUnits,
        a.currency,
        a.idempotencyKey,
      ]),
    async productForPlan(plan) {
      const rows = await sql.query<{ dodo_product_id: string }>(
        'select dodo_product_id from private.product_plan_map where plan = $1 and active limit 1',
        [plan],
      );
      return rows[0]?.dodo_product_id ?? null;
    },
    async zenTopupProduct() {
      const rows = await sql.query<{ dodo_product_id: string }>(
        'select dodo_product_id from private.zen_topup_products where active order by expected_amount_minor_units limit 1',
      );
      return rows[0]?.dodo_product_id ?? null;
    },
    async zenProductActive(productId) {
      const rows = await sql.query<{ active: boolean }>(
        'select active from private.zen_topup_products where dodo_product_id = $1',
        [productId],
      );
      return rows[0]?.active === true;
    },
    async customerIdForUser(accountId) {
      const rows = await sql.query<{ dodo_customer_id: string | null }>(
        'select dodo_customer_id from public.profiles where id = $1',
        [accountId],
      );
      return rows[0]?.dodo_customer_id ?? null;
    },
    async claimOutboxBatch(limit) {
      return (await sql.query<OutboxEvent>(
        'select * from private.claim_outbox_batch($1)',
        [limit],
      )).map((row) => ({
        ...row,
        payload: parseJson(row.payload),
      }));
    },
    async completeOutboxEvent(id) {
      await sql.query('select private.complete_outbox_event($1)', [id]);
    },
    async failOutboxEvent(id, nextAttemptAt, error) {
      await sql.query('select private.fail_outbox_event($1, $2::timestamptz, $3)', [
        id,
        nextAttemptAt,
        error,
      ]);
    },
  };
}
