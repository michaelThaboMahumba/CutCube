export interface SqlClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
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
  getSubscriptionManagement(accountId: string): Promise<Record<string, unknown>>;
  getManagementAction(
    accountId: string,
    action: string,
    idempotencyKey: string,
  ): Promise<Record<string, unknown>>;
  applySubscriptionChange(args: SubscriptionChangeArgs): Promise<Record<string, unknown>>;
  recordRefundAction(args: RefundActionArgs): Promise<Record<string, unknown>>;
  applyRefundEvent(args: RefundEventArgs): Promise<Record<string, unknown>>;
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

export interface SubscriptionChangeArgs {
  accountId: string;
  action: string;
  idempotencyKey: string;
  requestFingerprint: string;
  dodoSubscriptionId: string;
  status: string | null;
  cancelAtNextBillingDate: boolean;
  nextBillingDate: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
}

export interface RefundActionArgs {
  accountId: string;
  idempotencyKey: string;
  requestFingerprint: string;
  dodoPaymentId: string;
  dodoRefundId: string | null;
  amountMinorUnits: number | null;
  currency: string | null;
  reason: string | null;
  status: string;
  providerStatus: string | null;
  error: string | null;
  receipt: Record<string, unknown>;
}

export interface RefundEventArgs {
  dodoRefundId: string;
  status: string;
  providerStatus: string | null;
  amountMinorUnits: number | null;
  currency: string | null;
}
