const LOCAL_STATUSES = new Set([
  'active',
  'past_due',
  'on_hold',
  'paused',
  'cancelled',
  'expired',
  'failed',
]);

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function isoOrNull(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function mapDodoStatus(value: unknown): string | null {
  const s = str(value);
  return s && LOCAL_STATUSES.has(s) ? s : null;
}

export function normalizeRefundStatus(
  value: unknown,
): 'succeeded' | 'pending' | 'failed' {
  if (value === 'succeeded') return 'succeeded';
  if (value === 'failed') return 'failed';
  return 'pending';
}

export function mapInvoice(raw: unknown) {
  const inv = record(raw);
  const rawStatus = str(inv.status);
  const refunded = (num(inv.amount_refunded) ?? 0) > 0;
  const status = rawStatus === 'paid'
    ? refunded ? 'refunded' : 'paid'
    : rawStatus === 'void' || rawStatus === 'uncollectable'
    ? 'void'
    : 'open';
  return {
    id: str(inv.invoice_id) ?? '',
    date: isoOrNull(inv.created_at) ?? str(inv.created_at) ?? '',
    description: str(inv.memo) ?? `Invoice ${str(inv.invoice_id) ?? ''}`.trim(),
    amountMinor: num(inv.total_amount) ?? 0,
    currency: str(inv.currency) ?? 'USD',
    status,
    invoiceUrl: str(inv.hosted_url) ?? str(inv.pdf_url),
  };
}

export function mapPayment(raw: unknown) {
  const payment = record(raw);
  const card = str(payment.card_network);
  const last4 = str(payment.card_last_four);
  const method = card && last4 ? `${card} ending in ${last4}` : 'Payment';
  const status = str(payment.status);
  return {
    id: str(payment.payment_id) ?? '',
    date: isoOrNull(payment.created_at) ?? str(payment.created_at) ?? '',
    description: method,
    amountMinor: num(payment.total_amount) ?? 0,
    currency: str(payment.currency) ?? 'USD',
    status: status ?? 'succeeded',
    refundStatus: str(payment.refund_status),
    refundable: (status ?? 'succeeded') === 'succeeded' && str(payment.refund_status) !== 'full',
  };
}

export function mapPaymentMethod(raw: unknown) {
  const item = record(raw);
  const card = record(item.card);
  return {
    id: str(item.payment_method_id) ?? '',
    type: str(item.payment_method) ?? 'card',
    brand: str(card.card_network),
    last4: str(card.last4_digits),
    expMonth: str(card.expiry_month),
    expYear: str(card.expiry_year),
    lastUsedAt: isoOrNull(item.last_used_at),
  };
}

export function allocateRefundItems(
  rawItems: unknown,
  amountMinor: number,
): { item_id: string; amount: number }[] | null {
  if (!Array.isArray(rawItems)) return null;
  let remaining = amountMinor;
  const items: { item_id: string; amount: number }[] = [];
  for (const raw of rawItems) {
    const item = record(raw);
    const id = str(item.items_id);
    const refundable = Math.max(0, num(item.refundable_amount) ?? 0);
    if (!id || refundable <= 0) continue;
    const take = Math.min(remaining, refundable);
    if (take > 0) {
      items.push({ item_id: id, amount: take });
      remaining -= take;
    }
    if (remaining === 0) break;
  }
  return remaining === 0 && items.length > 0 ? items : null;
}

export function paymentTotal(raw: unknown): number {
  return num(record(raw).total_amount) ?? 0;
}

export function paymentCurrency(raw: unknown): string {
  return str(record(raw).currency) ?? 'USD';
}

export function paymentCustomerId(raw: unknown): string | null {
  return str(record(record(raw).customer).customer_id);
}

export function paymentRefundStatus(raw: unknown): string | null {
  return str(record(raw).refund_status);
}

export function paymentStatus(raw: unknown): string | null {
  return str(record(raw).status);
}
