import { useState } from 'react';
import { toast } from 'sonner';
import { BillingScreen } from '@/components/billingsdk/billing-screen';
import { PaymentMethodSelector } from '@/components/billingsdk/payment-method-selector';
import { PricingTableOne } from '@/components/billingsdk/pricing-table-one';
import { SubscriptionManagement } from '@/components/billingsdk/subscription-management';
import { UsageMeter } from '@/components/billingsdk/usage-meter';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { BillingHistoryPanel } from '@/features/billing/components/billing-history';
import {
  useBillingHistory,
  useBillingManagement,
  useBillingSummary,
  useCancelPlan,
  useResumePlan,
  useStartCheckout,
} from '@/hooks/use-billing';
import {
  type CheckoutMethod,
  type CurrentPlan,
  type Plan,
  planAmountLabel,
  planById,
  plans,
  pricingNotes,
} from '@/lib/billingsdk-config';
import { openExternal } from '@/lib/links';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth';
import type { BillingSummary } from '@/lib/billing-api';

function formatDate(value?: string | null) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

function displayPlan(plan: string): Plan {
  return (
    planById(plan) ?? {
      id: 'free',
      title: 'Free',
      description: 'Local editing is always free.',
      monthlyPrice: '0',
      buttonText: 'Choose a plan',
      features: [],
    }
  );
}

function isPlanMonthly(planId: string | undefined): boolean {
  return planId === 'go' || planId === 'pro';
}

export function BillingSection() {
  const session = useAuthStore((state) => state.session);
  const summary = useBillingSummary();
  const management = useBillingManagement();
  const history = useBillingHistory();
  const checkout = useStartCheckout();
  const cancel = useCancelPlan();
  const resume = useResumePlan();
  const [showPlans, setShowPlans] = useState(false);
  const [checkoutTarget, setCheckoutTarget] = useState<{ plan: string; title: string } | null>(
    null,
  );

  if (!isSupabaseConfigured) {
    return <p className="py-2 text-xs text-muted-foreground">Billing is not available in this build.</p>;
  }

  const data: BillingSummary = summary.data ?? ({ plan: 'free', status: 'inactive', allowances: [] } as BillingSummary);
  const allowances = data.allowances;

  if (!session) {
    // Show pricing cards for unauthenticated users to browse plans,
    // rather than just a sign-in wall. They can click "Choose Go"/"Choose Pro"
    // to start the sign-up flow.
    const plan = displayPlan(data.plan ?? 'zen');

    return (
      <div className="space-y-6 pt-2">
        <BillingScreen
          planName={plan.title}
          planPrice={plan.monthlyPrice}
          renewalDate={undefined}
          statusNote={undefined}
          totalBalance={data.zenBalance != null ? `${data.zenBalance.toLocaleString()} credits` : undefined}
          allowanceResetDate={undefined}
          onViewPlans={() => setShowPlans(true)}
        />
        {data.allowances.length > 0 && (
          <UsageMeter variant="circle" size="sm" title="Monthly usage" usage={data.allowances} />
        )}
        <PricingTableOne
          plans={plans}
          currentPlanId={data.plan !== 'none' ? data.plan : undefined}
          onPlanSelect={(planId) => openCheckout(planId)}
        />
        <ul className="space-y-1 text-xs text-muted-foreground">
          {pricingNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
        <BillingHistoryPanel />
      </div>
    );
  }

  if (summary.isPending) {
    return <p className="py-2 text-xs text-muted-foreground">Loading billing details…</p>;
  }

  if (summary.isError || !summary.data) {
    return (
      <p className="py-2 text-xs text-muted-foreground">
        {summary.error?.status === 401
          ? 'Sign in to see your plan and usage.'
          : 'Billing is not connected yet.'}
      </p>
    );
  }

  const managed = management.data;
  const plan = displayPlan(
    managed?.plan !== undefined && data.plan === 'none' ? managed.plan : (data.plan ?? 'free'),
  );
  const isMonthly = isPlanMonthly(data.plan as string | undefined);
  const subscriptionPlans = plans.filter((item) => item.type === 'monthly');
  const cancelled = Boolean(
    managed?.cancel_at_next_billing_date || managed?.status === 'cancelled',
  );
  const manageable = Boolean(managed?.has_subscription && managed.dodo_subscription_id);
  const accessEnds = formatDate(managed?.access_until ?? managed?.current_period_end);
  const nextBilling = formatDate(managed?.next_billing_date ?? data.renewalDate);
  const savedMethod = history.data?.paymentMethods?.[0];
  const paymentMethod = savedMethod
    ? savedMethod.brand && savedMethod.last4
      ? `${savedMethod.brand} ending in ${savedMethod.last4}`
      : savedMethod.type?.replace(/_/g, ' ') ?? ''
    : data?.paymentMethod ?? '';
  const price = isMonthly ? `${planAmountLabel(plan)} / month` : undefined;

  const currentPlan: CurrentPlan = {
    plan,
    type: isMonthly ? 'monthly' : 'payg',
    price,
    nextBillingDate: nextBilling,
    paymentMethod,
    status: cancelled ? 'cancelled' : (data?.status ?? (isMonthly ? 'active' : 'inactive')),
  };

  const openCheckout = (planId: string, title?: string) => {
    setCheckoutTarget({ plan: planId, title: title ?? planById(planId)?.title ?? planId });
  };

  const proceedToCheckout = async (method: CheckoutMethod) => {
    if (!checkoutTarget) return;
    try {
      await checkout.mutateAsync({ plan: checkoutTarget.plan, method });
      setCheckoutTarget(null);
      toast('Checkout opened in your browser');
    } catch (error) {
      toast('Could not open checkout', { description: errorMessage(error) });
    }
  };

  const cancelSubscription = async (planId: string) => {
    await cancel.mutateAsync(planId);
    toast('Subscription cancelled', {
      description: accessEnds
        ? `You keep access until ${accessEnds}.`
        : 'You keep access until the end of your billing period.',
    });
  };

  const resumeSubscription = async () => {
    try {
      await resume.mutateAsync(plan.id);
      toast('Subscription resumed');
    } catch (error) {
      toast('Could not resume subscription', { description: errorMessage(error) });
    }
  };

  return (
    <div className="space-y-6 pt-2">
      <BillingScreen
        planName={plan.title}
        planPrice={price}
        renewalDate={cancelled ? undefined : nextBilling}
        statusNote={
          cancelled
            ? `Cancelled. You keep ${plan.title} access${
                accessEnds ? ` until ${accessEnds}` : ' until the end of your billing period'
              }.`
            : undefined
        }
        totalBalance={
          data.zenBalance != null ? `${data.zenBalance.toLocaleString()} credits` : undefined
        }
        allowanceResetDate={formatDate(data?.periodEnd)}
        onViewPlans={!isMonthly ? () => setShowPlans((open) => !open) : undefined}
      />

      {allowances.length > 0 && (
        <UsageMeter variant="circle" size="sm" title="Monthly usage" usage={allowances} />
      )}

      {isMonthly && (
        <SubscriptionManagement
          currentPlan={currentPlan}
          cancelSubscription={
            manageable && !cancelled
              ? {
                  title: 'Cancel subscription',
                  description: `Cancel your ${plan.title} plan? You keep access until the end of the billing period.`,
                  plan,
                  triggerButtonText: 'Cancel subscription',
                  warningTitle: `You keep ${plan.title} until the end of this period`,
                  warningText: accessEnds
                    ? `Your plan stays active until ${accessEnds}. After that, you move to Zen pay-as-you-go.`
                    : 'Your plan stays active until the current billing period ends.',
                  onCancel: cancelSubscription,
                }
              : undefined
          }
          resumeSubscription={
            manageable && cancelled
              ? {
                  onResume: resumeSubscription,
                  busy: resume.isPending,
                  endsOn: accessEnds,
                }
              : undefined
          }
          updatePlan={{
            currentPlan: plan,
            plans: subscriptionPlans,
            triggerText: 'Change plan',
            onPlanChange: (planId) => openCheckout(planId),
          }}
        />
      )}

      {!isMonthly || showPlans && (
        <div className="space-y-3">
          <PricingTableOne
            plans={plans}
            currentPlanId={data?.plan !== 'none' ? data.plan : undefined}
            onPlanSelect={(planId) => openCheckout(planId)}
          />
          <ul className="space-y-1 text-xs text-muted-foreground">
            {pricingNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}

      <BillingHistoryPanel />

      <Dialog
        open={checkoutTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCheckoutTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{checkoutTarget?.title ?? 'Checkout'}</DialogTitle>
            <DialogDescription>
              Continue to secure checkout to complete your payment.
            </DialogDescription>
          </DialogHeader>
          <PaymentMethodSelector
            onProceed={(method: CheckoutMethod) => void proceedToCheckout(method)}
            busy={checkout.isPending}
            onManagePaymentMethods={
              data?.paymentMethodsUrl
                ? () => void openExternal(data.paymentMethodsUrl as string)
                : undefined
            }
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
