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
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { Plan } from '@/lib/billingsdk-config';
import { cn } from '@/lib/utils';

export interface UpdatePlanDialogProps {
  currentPlan: Plan;
  plans: Plan[];
  triggerText: string;
  onPlanChange: (planId: string) => void;
  className?: string;
  title?: string;
}

function priceLabel(plan: Plan) {
  if (plan.type === 'payg') return 'Pay as you go';
  const numeric = Number(plan.monthlyPrice);
  return Number.isFinite(numeric)
    ? `${plan.currency ?? '$'}${numeric.toFixed(2)} / month`
    : plan.monthlyPrice;
}

export function UpdatePlanDialog({
  currentPlan,
  plans,
  triggerText,
  onPlanChange,
  className,
  title = 'Change plan',
}: UpdatePlanDialogProps) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | undefined>(undefined);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSelected(undefined);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" className={className}>
          {triggerText}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Choose the plan that fits how often you make videos.
          </DialogDescription>
        </DialogHeader>

        {plans.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No plans available.</p>
        ) : (
          <RadioGroup value={selected} onValueChange={setSelected} className="gap-2">
            {plans.map((plan) => (
              <label
                key={plan.id}
                className={cn(
                  'flex cursor-pointer items-start justify-between gap-3 rounded-control border border-line p-3 transition-colors hover:bg-hover/40',
                  selected === plan.id && 'border-primary/60 bg-active/40',
                )}
              >
                <div className="flex items-start gap-2.5">
                  <RadioGroupItem value={plan.id} id={`plan-${plan.id}`} className="mt-0.5" />
                  <div className="space-y-0.5">
                    <Label htmlFor={`plan-${plan.id}`} className="cursor-pointer text-sm font-medium">
                      {plan.title}
                    </Label>
                    <p className="text-xs text-muted-foreground">{plan.description}</p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs">{priceLabel(plan)}</span>
              </label>
            ))}
          </RadioGroup>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
            Close
          </Button>
          <Button
            size="sm"
            disabled={!selected || selected === currentPlan.id}
            onClick={() => {
              if (selected) {
                onPlanChange(selected);
                setOpen(false);
              }
            }}
          >
            {selected === currentPlan.id ? 'Current plan' : 'Continue'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
