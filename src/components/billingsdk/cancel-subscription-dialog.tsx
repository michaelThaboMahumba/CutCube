import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { Plan } from '@/lib/billingsdk-config';

export interface CancelSubscriptionDialogProps {
  title: string;
  description: string;
  plan: Plan;
  triggerButtonText?: string;
  warningTitle?: string;
  warningText?: string;
  keepButtonText?: string;
  continueButtonText?: string;
  finalTitle?: string;
  finalWarningText?: string;
  confirmButtonText?: string;
  onCancel: (planId: string) => Promise<void> | void;
  onKeepSubscription?: (planId: string) => Promise<void> | void;
  onDialogClose?: () => void;
  className?: string;
}

export function CancelSubscriptionDialog({
  title,
  description,
  plan,
  triggerButtonText = 'Cancel subscription',
  warningTitle,
  warningText,
  keepButtonText = 'Keep plan',
  continueButtonText = 'Continue',
  finalTitle = 'Cancel this plan?',
  finalWarningText,
  confirmButtonText = 'Yes, cancel',
  onCancel,
  onKeepSubscription,
  onDialogClose,
  className,
}: CancelSubscriptionDialogProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setOpen(false);
    setConfirming(false);
    setError(null);
    onDialogClose?.();
  };

  const run = async (action: (planId: string) => Promise<void> | void) => {
    try {
      setLoading(true);
      setError(null);
      await action(plan.id);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else close();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className={className}>
          {triggerButtonText}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{confirming ? finalTitle : title}</DialogTitle>
          <DialogDescription>
            {confirming
              ? finalWarningText ??
                `You will lose ${plan.title} features at the end of your billing period.`
              : description}
          </DialogDescription>
        </DialogHeader>

        {!confirming && (warningTitle || warningText) && (
          <div className="rounded-control bg-bar p-3 text-xs">
            {warningTitle && <div className="font-medium">{warningTitle}</div>}
            {warningText && <p className="mt-1 text-muted-foreground">{warningText}</p>}
          </div>
        )}

        {error && <p className="text-xs text-danger">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          {!confirming ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={loading}
                onClick={() =>
                  onKeepSubscription ? void run(onKeepSubscription) : close()
                }
              >
                {keepButtonText}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={loading}
                onClick={() => setConfirming(true)}
              >
                {continueButtonText}
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={loading}
                onClick={() => setConfirming(false)}
              >
                Go back
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={loading}
                onClick={() => void run(onCancel)}
              >
                {loading ? 'Cancelling…' : confirmButtonText}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
