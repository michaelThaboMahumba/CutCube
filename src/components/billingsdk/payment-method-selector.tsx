import { CreditCard, Wallet } from '@phosphor-icons/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { cn } from '@/lib/utils';

export type PaymentMethod = 'cards' | 'digital-wallets';

export interface PaymentMethodSelectorProps {
  className?: string;
  onProceed?: (method: PaymentMethod, data: FormData) => void;
  onManagePaymentMethods?: () => void;
  disabled?: boolean;
  busy?: boolean;
}

const methods: { id: PaymentMethod; name: string; description: string; icon: typeof CreditCard }[] = [
  {
    id: 'cards',
    name: 'Card',
    description: 'Visa, Mastercard and other cards',
    icon: CreditCard,
  },
  {
    id: 'digital-wallets',
    name: 'Digital wallet',
    description: 'Available payment wallets',
    icon: Wallet,
  },
];

/**
 * Chooses a checkout method and hands off to the hosted Dodo checkout.
 * Card details are never collected by the desktop app.
 */
export function PaymentMethodSelector({
  className,
  onProceed,
  onManagePaymentMethods,
  disabled = false,
  busy = false,
}: PaymentMethodSelectorProps) {
  const [selected, setSelected] = useState<PaymentMethod>('cards');

  return (
    <div className={cn('space-y-3', className)}>
      <RadioGroup
        value={selected}
        onValueChange={(value) => setSelected(value as PaymentMethod)}
        className="gap-2"
      >
        {methods.map(({ id, name, description, icon: Icon }) => (
          <label
            key={id}
            className={cn(
              'flex cursor-pointer items-center gap-3 rounded-control border border-line p-3 transition-colors hover:bg-hover/40',
              selected === id && 'border-primary/60 bg-active/40',
            )}
          >
            <RadioGroupItem value={id} id={`payment-${id}`} />
            <Icon className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <Label htmlFor={`payment-${id}`} className="cursor-pointer text-sm font-medium">
                {name}
              </Label>
              <p className="text-xs text-muted-foreground">{description}</p>
            </div>
          </label>
        ))}
      </RadioGroup>

      <p className="text-xs text-muted-foreground">
        Payment details are entered on the secure checkout page. CutCube never stores your card.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={disabled || busy}
          onClick={() => onProceed?.(selected, new FormData())}
        >
          {busy ? 'Opening checkout…' : 'Continue to checkout'}
        </Button>
        {onManagePaymentMethods && (
          <Button size="sm" variant="secondary" onClick={onManagePaymentMethods}>
            Manage payment methods
          </Button>
        )}
      </div>
    </div>
  );
}
