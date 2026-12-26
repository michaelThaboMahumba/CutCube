import { useState } from 'react';
import { toast } from 'sonner';
import { BillingScreen } from '@/components/billingsdk/billing-screen';
import { InvoiceHistory } from '@/components/billingsdk/invoice-history';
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
import { useBillingSummary, useStartCheckout } from '@/hooks/use-billing';
import { openExternal } from '@/lib/links';
import {
  planById,
  plans,
  pricingNotes,
  type CheckoutMethod,
  type CurrentPlan,
  type Plan,
} from '@/lib/billingsdk-config';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth';

function formatDate(value?: string) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function displayPlan(plan: string): Plan {
  return planById(plan) ?? {
    id: 'free',
    title: 'Free',
    description: 'Local editing is always free.',
    monthlyPrice: '0',
    buttonText: 'Choose a plan',
    features: [],
  };
}

export function BillingSection() {
  const session = useAuthStore((state) => state.session);
  const summary = useBillingSummary();
  const checkout = useStartCheckout();
  const [showPlans, setShowPlans] = useState(false);
  const [checkoutTarget, setCheckoutTarget] = useState<{ plan: string; title: string } | null>(null);

  if (!isSupabaseConfigured || !session) {
    return (
      <p className="py-2 text-xs text-muted-foreground">
        {isSupabaseConfigured
          ? 'Sign in to see your plan and usage.'
          : 'Billing is not available in this build.'}
      </p>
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

  const data = summary.data;
  const plan = displayPlan(data.plan);
  const isSubscription = data.plan === 'go' || data.plan === 'pro';
  const subscriptionPlans = plans.filter((item) => item.type === 'monthly');

  const currentPlan: CurrentPlan = {
    plan,
    type: isSubscription ? 'monthly' : 'payg',
    price: data.price,
    nextBillingDate: formatDate(data.renewalDate),
    paymentMethod: data.paymentMethod,
    status: data.status ?? (isSubscription ? 'active' : 'inactive'),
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
      toast('Could not open checkout', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <div className="space-y-6 pt-2">
      <BillingScreen
        planName={plan.title}
        planPrice={data.price}
        renewalDate={formatDate(data.renewalDate)}
        totalBalance={
          data.zenBalance && data.zenBalance > 0
            ? `${data.zenBalance.toLocaleString()} credits`
            : undefined
        }
        allowanceResetDate={formatDate(data.periodEnd)}
        onViewPlans={!isSubscription ? () => setShowPlans((open) => !open) : undefined}
      />

      {data.allowances.length > 0 && (
        <UsageMeter
          variant="circle"
          size="sm"
          title="Monthly usage"
          usage={data.allowances}
        />
      )}

      {isSubscription && (
        <SubscriptionManagement
          currentPlan={currentPlan}
          updatePlan={{
            currentPlan: plan,
            plans: subscriptionPlans,
            triggerText: 'Change plan',
            onPlanChange: (planId) => openCheckout(planId),
          }}
        />
      )}

      {(!isSubscription || showPlans) && (
        <div className="space-y-3">
          <PricingTableOne
            plans={plans}
            onPlanSelect={(planId) => openCheckout(planId)}
          />
          <ul className="space-y-1 text-xs text-muted-foreground">
            {pricingNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}

      {data.invoices && data.invoices.length > 0 && (
        <InvoiceHistory invoices={data.invoices} />
      )}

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
              data.paymentMethodsUrl
                ? () => void openExternal(data.paymentMethodsUrl as string)
                : undefined
            }
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
