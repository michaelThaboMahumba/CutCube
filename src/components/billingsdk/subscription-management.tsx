import {
  CancelSubscriptionDialog,
  type CancelSubscriptionDialogProps,
} from '@/components/billingsdk/cancel-subscription-dialog';
import {
  UpdatePlanDialog,
  type UpdatePlanDialogProps,
} from '@/components/billingsdk/update-plan-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import type { CurrentPlan } from '@/lib/billingsdk-config';
import { cn } from '@/lib/utils';

export interface ResumeSubscriptionAction {
  onResume: () => Promise<void> | void;
  busy?: boolean;
  endsOn?: string;
}

export interface SubscriptionManagementProps {
  className?: string;
  currentPlan: CurrentPlan;
  cancelSubscription?: CancelSubscriptionDialogProps;
  resumeSubscription?: ResumeSubscriptionAction;
  updatePlan: UpdatePlanDialogProps;
}

export function SubscriptionManagement({
  className,
  currentPlan,
  cancelSubscription,
  resumeSubscription,
  updatePlan,
}: SubscriptionManagementProps) {
  const cancelled = currentPlan.status === 'cancelled';
  return (
    <div className={cn('space-y-3 text-left', className)}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{currentPlan.plan.title}</span>
          <Badge variant={currentPlan.status === 'active' ? 'default' : 'outline'}>
            {cancelled ? 'cancelled' : currentPlan.status}
          </Badge>
        </div>
        {currentPlan.price && (
          <span className="font-mono text-xs text-muted-foreground">{currentPlan.price}</span>
        )}
      </div>

      {currentPlan.plan.description && (
        <p className="text-xs text-muted-foreground">{currentPlan.plan.description}</p>
      )}

      {cancelled && (
        <p className="rounded-control border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs text-warning">
          Cancelled. You keep {currentPlan.plan.title} access
          {resumeSubscription?.endsOn
            ? ` until ${resumeSubscription.endsOn}`
            : ' until the end of the billing period'}
          .
        </p>
      )}

      <Separator />

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <div className="text-muted-foreground">
            {cancelled ? 'Access ends' : 'Next billing date'}
          </div>
          <div className="mt-0.5 font-medium">
            {cancelled
              ? (resumeSubscription?.endsOn ?? currentPlan.nextBillingDate ?? '—')
              : (currentPlan.nextBillingDate ?? '—')}
          </div>
        </div>
        <div>
          <div className="text-muted-foreground">Payment method</div>
          <div className="mt-0.5 font-medium">{currentPlan.paymentMethod ?? 'Managed by Dodo'}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <UpdatePlanDialog {...updatePlan} />
        {cancelled && resumeSubscription ? (
          <Button
            size="sm"
            disabled={resumeSubscription.busy}
            onClick={() => void resumeSubscription.onResume()}
          >
            {resumeSubscription.busy ? 'Resuming…' : 'Resume plan'}
          </Button>
        ) : (
          !cancelled && cancelSubscription && <CancelSubscriptionDialog {...cancelSubscription} />
        )}
      </div>
    </div>
  );
}
