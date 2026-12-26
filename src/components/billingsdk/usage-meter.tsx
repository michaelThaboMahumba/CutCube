import { Badge } from '@/components/ui/badge';
import type { Usage } from '@/lib/billingsdk-config';
import { cn } from '@/lib/utils';

export type { Usage };

export interface UsageMeterProps {
  usage: Usage[];
  className?: string;
  variant?: 'linear' | 'circle';
  size?: 'sm' | 'md' | 'lg';
  title?: string;
  description?: string;
  progressColor?: 'default' | 'usage';
}

function statusFor(percentage: number) {
  if (percentage >= 90) return 'text-danger';
  if (percentage >= 75) return 'text-warning';
  return 'text-primary';
}

function statusBadge(percentage: number) {
  if (percentage >= 90) return <Badge variant="destructive">Almost out</Badge>;
  if (percentage >= 75) return <Badge variant="secondary">Running low</Badge>;
  return null;
}

function CircleUsageItem({ item, size }: { item: Usage; size: 'sm' | 'md' | 'lg' }) {
  const config = {
    sm: { circle: 72, stroke: 5, text: 'text-xs' },
    md: { circle: 92, stroke: 6, text: 'text-sm' },
    lg: { circle: 112, stroke: 7, text: 'text-base' },
  }[size];
  const limit = Math.max(item.limit, 0);
  const percentage = limit > 0 ? Math.min((item.usage / limit) * 100, 100) : 0;
  const remaining = Math.max(limit - item.usage, 0);
  const radius = (config.circle - config.stroke) / 2;
  const circumference = radius * 2 * Math.PI;
  const color = statusFor(percentage);

  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <span className="truncate text-xs font-medium">{item.name}</span>
      <div className="relative">
        <svg width={config.circle} height={config.circle} className="-rotate-90" aria-hidden="true">
          <circle
            cx={config.circle / 2}
            cy={config.circle / 2}
            r={radius}
            strokeWidth={config.stroke}
            className="stroke-line"
            fill="transparent"
          />
          <circle
            cx={config.circle / 2}
            cy={config.circle / 2}
            r={radius}
            strokeWidth={config.stroke}
            strokeDasharray={circumference}
            strokeDashoffset={circumference - (percentage / 100) * circumference}
            strokeLinecap="round"
            className={cn('stroke-current transition-[stroke-dashoffset] duration-300', color)}
            fill="transparent"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={cn('font-mono font-medium', config.text)}>{Math.round(percentage)}%</span>
          <span className="text-[10px] text-muted-foreground">used</span>
        </div>
      </div>
      <span className="font-mono text-[11px] text-muted-foreground">
        {remaining.toLocaleString()} left
      </span>
      {statusBadge(percentage)}
    </div>
  );
}

function LinearUsageItem({ item, size }: { item: Usage; size: 'sm' | 'md' | 'lg' }) {
  const barHeight = size === 'lg' ? 'h-2' : 'h-1.5';
  const limit = Math.max(item.limit, 0);
  const percentage = limit > 0 ? Math.min((item.usage / limit) * 100, 100) : 0;
  const remaining = Math.max(limit - item.usage, 0);
  const color = statusFor(percentage);

  return (
    <div className="space-y-1.5 py-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate font-medium">{item.name}</span>
        <span className="font-mono text-muted-foreground">
          {remaining.toLocaleString()} / {limit.toLocaleString()} left
        </span>
      </div>
      <div className={cn('w-full overflow-hidden rounded-full bg-track', barHeight)}>
        <div
          className={cn('h-full rounded-full bg-current transition-[width] duration-300', color)}
          style={{ width: `${percentage}%` }}
        />
      </div>
      {statusBadge(percentage)}
    </div>
  );
}

export function UsageMeter({
  usage,
  className,
  variant = 'linear',
  size = 'md',
  title,
  description,
}: UsageMeterProps) {
  if (!usage?.length) return null;

  return (
    <div className={cn('w-full', className)}>
      {(title || description) && (
        <div className="mb-3 space-y-0.5">
          {title && <h3 className="text-xs font-medium">{title}</h3>}
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      )}
      {variant === 'circle' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {usage.map((item, index) => (
            <CircleUsageItem key={item.name || index} item={item} size={size} />
          ))}
        </div>
      ) : (
        <div className="divide-y divide-border/60">
          {usage.map((item, index) => (
            <LinearUsageItem key={item.name || index} item={item} size={size} />
          ))}
        </div>
      )}
    </div>
  );
}
