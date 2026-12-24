import { ArrowsClockwise, WarningCircle } from '@phosphor-icons/react';
import { assetMeta } from '@/features/library/model/media-asset';
import type { MediaAsset } from '@/features/library/model/media-asset';
import { cn } from '@/lib/utils';

function thumbGradient(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  }
  const hue = 150 + (hash % 40);
  return `linear-gradient(120deg, hsl(${hue} 28% 24%), hsl(${hue + 30} 32% 11%))`;
}

export function VideoRow({
  asset,
  active,
  onSelect,
  onRetry,
}: {
  asset: MediaAsset;
  active: boolean;
  onSelect: () => void;
  onRetry: () => void;
}) {
  return (
    <div className={cn('border-b border-line', active && 'bg-active/60')}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? 'true' : undefined}
        className="flex w-full gap-2 px-3 pt-2 text-left outline-none hover:bg-hover focus-visible:bg-hover"
      >
        <span
          aria-hidden
          className="h-8 w-14 shrink-0 rounded-clip"
          style={{ background: thumbGradient(asset.id) }}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px]">{asset.name}</span>
          <span className="flex items-center gap-1 text-[12px] text-muted">
            <span className="font-mono">{assetMeta(asset)}</span>
          </span>
        </span>
      </button>

      <div className="mx-3 mt-1.5 mb-2 h-[3px] overflow-hidden rounded-sm bg-line">
        <div
          className={cn('h-full rounded-sm', asset.status === 'error' ? 'bg-[#e3b866]' : 'bg-accent')}
          style={{ width: `${asset.progress}%` }}
        />
      </div>

      {(asset.status === 'error' || asset.status === 'cancelled') && (
        <div className="flex items-center gap-2 px-3 pb-2 text-[12px] text-muted">
          <WarningCircle className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {asset.status === 'error' ? 'Could not read this video.' : 'Stopped.'}
          </span>
          <button
            type="button"
            onClick={onRetry}
            className="flex shrink-0 items-center gap-1 rounded-control border border-control px-1.5 py-0.5 text-[12px] text-ink outline-none hover:bg-hover focus-visible:border-accent"
          >
            <ArrowsClockwise className="size-3" />
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
