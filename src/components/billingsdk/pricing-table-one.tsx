import { Check, Star } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { type Plan, planAmountLabel } from '@/lib/billingsdk-config';
import { cn } from '@/lib/utils';

export interface PricingTableOneProps {
  className?: string;
  plans: Plan[];
  title?: string;
  description?: string;
  onPlanSelect?: (planId: string) => void;
  currentPlanId?: string;
  size?: 'small' | 'medium' | 'large';
  theme?: 'minimal' | 'classic';
  disabled?: boolean;
}

function originalPrice(plan: Plan): string | null {
  if (!plan.originalMonthlyPrice) return null;
  const raw = plan.originalMonthlyPrice.trim();
  return raw.startsWith('$') || raw.startsWith('€') || raw.startsWith('£')
    ? raw
    : `${plan.currency ?? '$'}${raw}`;
}

export function PricingTableOne({
  className,
  plans,
  title,
  description,
  onPlanSelect,
  currentPlanId,
  size = 'medium',
  disabled = false,
}: PricingTableOneProps) {
  return (
    <section className={cn('flex flex-col gap-4', className)}>
      {(title || description) && (
        <div className="space-y-1">
          {title && <h2 className="text-sm font-medium">{title}</h2>}
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      )}

      <div
        className={cn(
          'grid grid-cols-1 gap-4',
          size === 'large' ? 'lg:grid-cols-3' : 'md:grid-cols-3',
        )}
      >
        {plans.map((plan) => {
          const current = currentPlanId === plan.id;
          const oldPrice = originalPrice(plan);
          const isPayg = plan.type === 'payg';
          return (
            <article
              key={plan.id}
              className={cn('pricing-card', plan.highlight && 'pricing-card-featured')}
            >
              {current && (
                <span className="absolute top-3 right-3 z-10 rounded-full border border-primary/50 bg-panel/85 px-2 py-0.5 text-[10px] font-medium text-primary">
                  Current plan
                </span>
              )}

              <div className="flex flex-wrap items-center gap-2 pr-14">
                <h3 className="text-[26px] leading-none font-medium tracking-tight text-ink">
                  {plan.title}
                </h3>
                {plan.badge && (
                  <span className="rounded-full border border-muted/40 px-2.5 py-0.5 text-[10px] font-medium text-muted">
                    {plan.badge}
                  </span>
                )}
              </div>
              <p className="mt-2 min-h-[34px] text-[12px] leading-snug text-muted">
                {plan.description}
              </p>

              <div className="mt-6 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="text-[30px] leading-none font-medium tracking-tight text-ink">
                  {planAmountLabel(plan)}
                </span>
                <span className="text-[13px] text-muted">{isPayg ? 'credits' : '/ month'}</span>
                {oldPrice && (
                  <span className="ml-1 text-[13px] text-muted/70 line-through">{oldPrice}</span>
                )}
              </div>

              <Button
                variant="secondary"
                className="mt-5 h-10 w-full rounded-[10px] border-line bg-control/55 text-[13px] font-medium text-ink hover:bg-control"
                disabled={disabled || current}
                onClick={() => onPlanSelect?.(plan.id)}
                aria-label={current ? `${plan.title} is your current plan` : `Select ${plan.title}`}
              >
                {current ? 'Current plan' : plan.buttonText}
              </Button>

              <ul className="mt-6 flex-1 space-y-3 text-[12px] leading-snug text-muted">
                {plan.features.map((feature, index) => (
                  <li key={`${plan.id}-${feature.name}`} className="flex items-start gap-2.5">
                    {index === 0 ? (
                      <Star className="mt-0.5 size-3.5 shrink-0 text-ink" weight="regular" />
                    ) : (
                      <Check className="mt-0.5 size-3.5 shrink-0 text-muted" weight="bold" />
                    )}
                    <span className={cn(index === 0 && 'font-medium text-ink')}>
                      {feature.name}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}
