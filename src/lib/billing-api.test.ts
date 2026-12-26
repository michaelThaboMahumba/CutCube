import { describe, expect, it } from 'vitest';
import {
  type BillingPayment,
  formatBillingDate,
  formatMinor,
  mapInvoiceItems,
  mapUsageSummary,
  refundStatusLabel,
} from './billing-api';
import type { UsageSummary } from './usage-api';

function summary(overrides: Partial<UsageSummary['subscription']> = {}): UsageSummary {
  return {
    account_id: 'user-1',
    account_version: 1,
    config_version: 1,
    subscription: {
      plan: 'go',
      entitled: true,
      status: 'active',
      period_start: '2026-12-01T00:00:00Z',
      period_end: '2027-01-01T00:00:00Z',
      ...overrides,
    },
    payment_sources: { subscription_allowance: true, zen_wallet: true },
    zen: {
      currency: 'credits',
      balance_credits: 120,
      reserved_credits: 20,
      available_credits: 100,
    },
    period: {
      id: 'period-1',
      start: '2026-12-01T00:00:00Z',
      end: '2027-01-01T00:00:00Z',
      source: 'subscription',
    },
    services: [
      {
        service: 'transcription',
        unit: 'seconds',
        display_unit: 'minutes',
        allowance: 600,
        consumed: 120,
        reserved: 30,
        available: 450,
        max_operation_quantity: 600,
        overage_to_zen: true,
        customer_overage_enabled: true,
      },
      {
        service: 'local_only',
        unit: 'operations',
        display_unit: 'operations',
        allowance: 0,
        consumed: 0,
        reserved: 0,
        available: 0,
        max_operation_quantity: 0,
        overage_to_zen: false,
        customer_overage_enabled: false,
      },
    ],
  };
}

describe('billing presentation mappings', () => {
  it('maps server usage to billing summary without recalculating entitlements', () => {
    const result = mapUsageSummary(summary());
    expect(result.plan).toBe('go');
    expect(result.status).toBe('active');
    expect(result.zenBalance).toBe(100);
    expect(result.renewalDate).toBe('2027-01-01T00:00:00Z');
    expect(result.allowances).toEqual([{ name: 'Cloud transcription', usage: 150, limit: 600 }]);
  });

  it('shows no plan when the subscription is not entitled', () => {
    const result = mapUsageSummary(summary({ entitled: false, status: 'cancelled' }));
    expect(result.plan).toBe('none');
    expect(result.status).toBe('cancelled');
  });

  it('maps invoices into history rows with locale currency', () => {
    const rows = mapInvoiceItems([
      {
        id: 'inv_1',
        date: '2026-12-01T12:00:00Z',
        description: 'Go plan',
        amountMinor: 999,
        currency: 'USD',
        status: 'paid',
        invoiceUrl: 'https://example.com/invoice',
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('inv_1');
    expect(rows[0].amount).toContain('9.99');
    expect(rows[0].invoiceUrl).toBe('https://example.com/invoice');
    expect(formatMinor(500, 'USD')).toContain('5.00');
    expect(formatBillingDate('not-a-date')).toBe('not-a-date');
  });

  it('labels payment refund states', () => {
    const base: BillingPayment = {
      id: 'pay_1',
      date: '2026-12-01T00:00:00Z',
      description: 'Visa ending in 4242',
      amountMinor: 999,
      currency: 'USD',
      status: 'succeeded',
      refundStatus: null,
      refundable: true,
    };
    expect(refundStatusLabel(base)).toBeNull();
    expect(refundStatusLabel({ ...base, refundStatus: 'full' })).toBe('Refunded');
    expect(refundStatusLabel({ ...base, refundStatus: 'partial' })).toBe('Partially refunded');
  });
});
