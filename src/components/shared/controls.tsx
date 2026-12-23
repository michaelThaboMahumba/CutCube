import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface IconButtonProps extends ComponentProps<'button'> {
  label: string;
  active?: boolean;
  children: ReactNode;
}

export function IconButton({ label, active, className, children, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        'grid size-7 shrink-0 place-items-center rounded-control text-ink/80 outline-none hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent',
        active && 'bg-active text-accent',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Separator() {
  return <span aria-hidden className="mx-1.5 h-[18px] w-px shrink-0 bg-line" />;
}
