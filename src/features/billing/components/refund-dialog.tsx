import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { type BillingPayment, formatBillingDate, formatMinor } from '@/lib/billing-api';

export interface RefundRequest {
  amountMinor?: number;
  reason?: string;
}

export interface RefundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payment: BillingPayment | null;
  busy?: boolean;
  onRefund: (input: RefundRequest) => Promise<void>;
}

const inputClass =
  'h-8 w-full rounded-control border border-input bg-background px-2.5 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

export function RefundDialog({
  open,
  onOpenChange,
  payment,
  busy = false,
  onRefund,
}: RefundDialogProps) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = (next: boolean) => {
    if (!next) {
      setAmount('');
      setReason('');
      setError(null);
    }
    onOpenChange(next);
  };

  const submit = async () => {
    if (!payment) return;
    let amountMinor: number | undefined;
    const trimmed = amount.trim().replace(/[^0-9.]/g, '');
    if (trimmed) {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError('Enter a valid refund amount.');
        return;
      }
      amountMinor = Math.round(parsed * 100);
      if (amountMinor > payment.amountMinor) {
        setError('The refund amount cannot exceed the payment.');
        return;
      }
    }
    try {
      setError(null);
      await onRefund({ amountMinor, reason: reason.trim() || undefined });
      close(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request this refund.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Request a refund</DialogTitle>
          <DialogDescription>
            {payment
              ? `Refund for ${payment.description} on ${formatBillingDate(payment.date) ?? payment.date} (${formatMinor(payment.amountMinor, payment.currency)}).`
              : 'Choose a payment to refund.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <label className="block space-y-1 text-xs text-muted-foreground">
            <span>Amount ({payment?.currency ?? 'USD'})</span>
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder={
                payment ? `Full payment: ${(payment.amountMinor / 100).toFixed(2)}` : 'Full payment'
              }
              className={inputClass}
              aria-label="Refund amount"
            />
            <span className="block text-[11px] text-muted-foreground/80">
              Leave empty to refund the full payment. Refunds are reviewed by the payment provider.
            </span>
          </label>

          <label className="block space-y-1 text-xs text-muted-foreground">
            <span>Reason (optional)</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={3000}
              placeholder="Tell us why you are requesting a refund."
              className="w-full resize-none rounded-control border border-input bg-background px-2.5 py-2 text-sm text-ink outline-none placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              aria-label="Refund reason"
            />
          </label>

          {error && <p className="text-xs text-danger">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => close(false)}>
            Close
          </Button>
          <Button size="sm" disabled={busy || !payment} onClick={() => void submit()}>
            {busy ? 'Requesting…' : 'Request refund'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
