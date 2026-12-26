import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

export interface BillingScreenProps {
  className?: string;
  planName?: string;
  planPrice?: string;
  renewalDate?: string;
  totalBalance?: string;
  allowanceResetDate?: string;
  statusNote?: string;
  onViewPlans?: () => void;
  onCancelPlan?: () => void;
  onBuyCredits?: () => void;
}

/** Minimal billing summary for the desktop settings pane. */
export function BillingScreen({
  className,
  planName,
  planPrice,
  renewalDate,
  totalBalance,
  allowanceResetDate,
  statusNote,
  onViewPlans,
  onCancelPlan,
  onBuyCredits,
}: BillingScreenProps) {
  return (
    <div className={cn('space-y-4', className)}>
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-medium">{planName ?? 'No subscription'}</span>
            {planPrice && <span className="text-xs text-muted-foreground">{planPrice}</span>}
          </div>
          <div className="flex items-center gap-2">
            {onViewPlans && (
              <Button variant="secondary" size="sm" onClick={onViewPlans}>
                Plans
              </Button>
            )}
            {onCancelPlan && (
              <Button variant="outline" size="sm" onClick={onCancelPlan}>
                Cancel plan
              </Button>
            )}
          </div>
        </div>
        {renewalDate && <p className="text-xs text-muted-foreground">Renews on {renewalDate}</p>}
        {statusNote && <p className="text-xs text-warning">{statusNote}</p>}
        {allowanceResetDate && (
          <p className="text-xs text-muted-foreground">
            Monthly allowances reset on {allowanceResetDate}.
          </p>
        )}
      </section>

      {totalBalance !== undefined && (
        <>
          <Separator />
          <section className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">Zen credits</div>
              <p className="text-xs text-muted-foreground">
                Used for cloud AI after your monthly allowance, or with no subscription.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm">{totalBalance}</span>
              {onBuyCredits && (
                <Button size="sm" onClick={onBuyCredits}>
                  Add credits
                </Button>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
