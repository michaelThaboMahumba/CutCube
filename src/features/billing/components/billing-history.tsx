import { useState } from 'react';
import { toast } from 'sonner';
import { InvoiceHistory } from '@/components/billingsdk/invoice-history';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useBillingHistory, useOpenBillingPortal, useRefundPayment } from '@/hooks/use-billing';
import {
  type BillingPayment,
  formatBillingDate,
  formatMinor,
  mapInvoiceItems,
  refundStatusLabel,
} from '@/lib/billing-api';
import { RefundDialog } from './refund-dialog';

function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

export function BillingHistoryPanel() {
  const history = useBillingHistory();
  const portal = useOpenBillingPortal();
  const refund = useRefundPayment();
  const [refundTarget, setRefundTarget] = useState<BillingPayment | null>(null);

  const openPortal = async () => {
    try {
      await portal.mutateAsync();
    } catch (error) {
      toast('Could not open billing portal', { description: errorMessage(error) });
    }
  };

  const requestRefund = async (input: { amountMinor?: number; reason?: string }) => {
    if (!refundTarget) return;
    await refund.mutateAsync({ paymentId: refundTarget.id, ...input });
    toast('Refund requested', {
      description: 'The payment provider will process this refund and update its status here.',
    });
  };

  if (history.isPending) {
    return <p className="text-xs text-muted-foreground">Loading billing history…</p>;
  }

  if (history.isError) {
    return (
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Billing history</h3>
        <p className="text-xs text-muted-foreground">
          {history.error?.status === 401
            ? 'Sign in to see your billing history.'
            : 'Billing history is not available right now.'}
        </p>
      </section>
    );
  }

  const data = history.data;
  if (!data) return null;
  const invoices = mapInvoiceItems(data.invoices);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Billing history</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Payments, invoices and saved payment methods.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={portal.isPending}
          onClick={() => void openPortal()}
        >
          {portal.isPending ? 'Opening…' : 'Manage payment methods'}
        </Button>
      </div>

      {data.payments.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-muted-foreground">Payments</h4>
          <div className="overflow-hidden rounded-control border border-line">
            {data.payments.map((payment) => {
              const refundLabel = refundStatusLabel(payment);
              return (
                <div
                  key={payment.id}
                  className="flex flex-wrap items-center gap-3 border-b border-line/70 px-3 py-2.5 text-xs last:border-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-ink">{payment.description}</div>
                    <div className="mt-0.5 text-muted-foreground">
                      {formatBillingDate(payment.date) ?? payment.date} ·{' '}
                      {formatMinor(payment.amountMinor, payment.currency)}
                    </div>
                  </div>
                  {refundLabel && <Badge variant="secondary">{refundLabel}</Badge>}
                  {payment.refundable && (
                    <Button size="sm" variant="secondary" onClick={() => setRefundTarget(payment)}>
                      Refund
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data.paymentMethods.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-muted-foreground">Saved payment methods</h4>
          <div className="overflow-hidden rounded-control border border-line">
            {data.paymentMethods.map((method) => (
              <div
                key={method.id}
                className="flex items-center justify-between gap-3 border-b border-line/70 px-3 py-2.5 text-xs last:border-0"
              >
                <span className="text-ink">
                  {method.brand && method.last4
                    ? `${method.brand} •••• ${method.last4}`
                    : method.type.replace(/_/g, ' ')}
                </span>
                {method.expMonth && method.expYear && (
                  <span className="font-mono text-muted-foreground">
                    {method.expMonth}/{method.expYear}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <InvoiceHistory
        title="Invoices"
        description="Receipts for subscription payments and credit top-ups."
        invoices={invoices}
      />

      <RefundDialog
        open={refundTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRefundTarget(null);
        }}
        payment={refundTarget}
        busy={refund.isPending}
        onRefund={requestRefund}
      />
    </section>
  );
}
