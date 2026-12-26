import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  CancelSubscriptionDialog,
  type CancelSubscriptionDialogProps,
} from '@/components/billingsdk/cancel-subscription-dialog';
import {
  UpdatePlanDialog,
  type UpdatePlanDialogProps,
} from '@/components/billingsdk/update-plan-dialog';
import type { CurrentPlan } from '@/lib/billingsdk-config';
import { cn } from '@/lib/utils';

export interface SubscriptionManagementProps {
  className?: string;
  currentPlan: CurrentPlan;
  cancelSubscription?: CancelSubscriptionDialogProps;
  updatePlan: UpdatePlanDialogProps;
}

export function SubscriptionManagement({
  className,
  currentPlan,
  cancelSubscription,
  updatePlan,
}: SubscriptionManagementProps) {
  return (
    <div className={cn('space-y-3 text-left', className)}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{currentPlan.plan.title}</span>
          <Badge variant={currentPlan.status === 'active' ? 'default' : 'outline'}>
            {currentPlan.status}
          </Badge>
        </div>
        {currentPlan.price && (
          <span className="font-mono text-xs text-muted-foreground">{currentPlan.price}</span>
        )}
      </div>

      {currentPlan.plan.description && (
        <p className="text-xs text-muted-foreground">{currentPlan.plan.description}</p>
      )}

      <Separator />

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <div className="text-muted-foreground">Next billing date</div>
          <div className="mt-0.5 font-medium">{currentPlan.nextBillingDate ?? '—'}</div>
        </div>
        <div>
          <div className="text-muted-foreground">Payment method</div>
          <div className="mt-0.5 font-medium">{currentPlan.paymentMethod ?? 'Managed by Dodo'}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <UpdatePlanDialog {...updatePlan} />
        {cancelSubscription && <CancelSubscriptionDialog {...cancelSubscription} />}
      </div>
    </div>
  );
}
