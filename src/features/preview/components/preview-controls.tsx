import { Pause, Play, SkipBack, SkipForward } from '@phosphor-icons/react';
import type { RefObject } from 'react';
import { IconButton } from '@/components/shared/controls';
import { formatTimecode } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { TimelineMode } from '@/stores/layout';
import type { ExportFormat } from '@/stores/project';

function Segment({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-[24px] px-3 text-[12px] outline-none',
        active ? 'bg-accent font-semibold text-accent-ink' : 'text-ink/80 hover:bg-hover',
      )}
    >
      {children}
    </button>
  );
}

export function PreviewControls({
  timeRef,
  playing,
  total,
  timelineMode,
  format,
  onSeek,
  onTogglePlayback,
  onTimelineModeChange,
  onFormatToggle,
}: {
  timeRef: RefObject<HTMLSpanElement | null>;
  playing: boolean;
  total: number;
  timelineMode: TimelineMode;
  format: ExportFormat;
  onSeek: (delta: number) => void;
  onTogglePlayback: () => void;
  onTimelineModeChange: (mode: TimelineMode) => void;
  onFormatToggle: () => void;
}) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-t border-line bg-panel px-3">
      <IconButton label="Previous frame" onClick={() => onSeek(-1)}>
        <SkipBack className="size-4" />
      </IconButton>
      <IconButton label={playing ? 'Pause' : 'Play'} active={playing} onClick={onTogglePlayback}>
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </IconButton>
      <IconButton label="Next frame" onClick={() => onSeek(1)}>
        <SkipForward className="size-4" />
      </IconButton>

      <span ref={timeRef} className="ml-2 font-mono text-[12px]" />
      <span className="font-mono text-[12px] text-muted">/ {formatTimecode(total)}</span>
      <div className="flex-1" />

      <div className="flex overflow-hidden rounded-control border border-control">
        <Segment active={timelineMode === 'source'} onClick={() => onTimelineModeChange('source')}>
          Source
        </Segment>
        <Segment active={timelineMode === 'reel'} onClick={() => onTimelineModeChange('reel')}>
          Reel
        </Segment>
      </div>
      <button
        type="button"
        onClick={onFormatToggle}
        className="ml-2 h-[26px] rounded-control border border-control bg-hover px-2.5 text-[12px] outline-none hover:bg-active"
      >
        {format === 'vertical' ? '9:16' : '16:9'}
      </button>
    </div>
  );
}
