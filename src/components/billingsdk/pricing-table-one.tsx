import { Check } from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import type { Plan } from '@/lib/billingsdk-config';

export interface PricingTableOneProps {
  className?: string;
  plans: Plan[];
  title?: string;
  description?: string;
  onPlanSelect?: (planId: string) => void;
  size?: 'small' | 'medium' | 'large';
  theme?: 'minimal' | 'classic';
  disabled?: boolean;
}

function formatPrice(plan: Plan) {
  if (plan.type === 'payg') return 'Pay as you go';
  const numeric = Number(plan.monthlyPrice);
  return Number.isFinite(numeric) ? `${plan.currency ?? '$'}${numeric.toFixed(2)}` : plan.monthlyPrice;
}

export function PricingTableOne({
  className,
  plans,
  title,
  description,
  onPlanSelect,
  size = 'small',
  disabled = false,
}: PricingTableOneProps) {
  const padding = size === 'large' ? 'p-4' : size === 'medium' ? 'p-3' : 'p-2.5';

  return (
    <section className={cn('flex flex-col gap-4', className)}>
      {(title || description) && (
        <div className="space-y-1">
          {title && <h2 className="text-sm font-medium">{title}</h2>}
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className={cn(
              'flex flex-col rounded-control border border-line bg-bar',
              plan.highlight && 'border-primary/40',
              padding,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{plan.title}</span>
              {plan.badge && (
                <Badge variant="secondary" className="text-[10px]">
                  {plan.badge}
                </Badge>
              )}
            </div>

            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-lg font-semibold tracking-tight">{formatPrice(plan)}</span>
              {plan.type === 'monthly' && (
                <span className="text-xs text-muted-foreground">/ month</span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{plan.description}</p>

            <Separator className="my-3" />

            <ul className="flex-1 space-y-1.5 text-xs text-muted-foreground">
              {plan.features.map((feature, index) => (
                <li key={`${plan.id}-${index}`} className="flex items-start gap-1.5">
                  <Check className="mt-0.5 size-3 shrink-0 text-primary" weight="bold" />
                  <span>{feature.name}</span>
                </li>
              ))}
            </ul>

            <Button
              className="mt-4 w-full"
              size="sm"
              disabled={disabled}
              onClick={() => onPlanSelect?.(plan.id)}
              aria-label={`Select ${plan.title}`}
            >
              {plan.buttonText}
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
