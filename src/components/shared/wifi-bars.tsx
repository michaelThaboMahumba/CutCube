import type { ConnectionState } from '@/hooks/use-connection';
import { cn } from '@/lib/utils';

const LEVEL: Record<ConnectionState, number> = {
  online: 4,
  slow: 3,
  offline: 2,
  'ai-unreachable': 1,
};

const TONE: Record<ConnectionState, string> = {
  online: 'bg-muted',
  slow: 'bg-warning',
  offline: 'bg-muted',
  'ai-unreachable': 'bg-danger',
};

const HEIGHTS = ['h-1', 'h-1.5', 'h-2', 'h-2.5'];

/**
 * Four-bar signal meter. Bars drop as the connection degrades; it only turns
 * red at one bar, which means a CutCube service (not just the network) failed.
 */
export function WifiBars({ state, className }: { state: ConnectionState; className?: string }) {
  const level = LEVEL[state];

  return (
    <span aria-hidden className={cn('flex h-3 items-end gap-[2px]', className)}>
      {HEIGHTS.map((height, index) => (
        <span
          key={height}
          className={cn(
            'w-[2px] rounded-[1px]',
            height,
            index < level ? TONE[state] : 'bg-line',
          )}
        />
      ))}
    </span>
  );
}
