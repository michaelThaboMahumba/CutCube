import type { ComponentProps, ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface IconButtonProps extends ComponentProps<'button'> {
  /** Plain-English tooltip and accessible name for the action. */
  label: string;
  active?: boolean;
  children: ReactNode;
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right';
}

export function IconButton({
  label,
  active,
  className,
  children,
  tooltipSide = 'bottom',
  ...props
}: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          className={cn(
            'grid size-7 shrink-0 place-items-center rounded-control text-ink/80 outline-none hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-40',
            active && 'bg-active text-accent',
            className,
          )}
          {...props}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side={tooltipSide}>{label}</TooltipContent>
    </Tooltip>
  );
}

export function Separator() {
  return <span aria-hidden className="mx-1.5 h-[18px] w-px shrink-0 bg-line" />;
}
