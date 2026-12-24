import { FilmStrip, Pause, Play, SkipBack, SkipForward } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef } from 'react';
import { IconButton } from '@/components/shared/controls';
import { formatTimecode } from '@/lib/format';
import { buildReelClips, reelDuration } from '@/lib/reel';
import { cn } from '@/lib/utils';
import { useLayoutStore } from '@/stores/layout';
import { usePlaybackStore } from '@/stores/playback';
import { activeAsset, useProjectStore } from '@/stores/project';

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

export function PreviewPane() {
  const asset = useProjectStore(activeAsset);
  const scenes = useProjectStore((state) => state.scenes);
  const format = useProjectStore((state) => state.format);
  const setFormat = useProjectStore((state) => state.setFormat);

  const playing = usePlaybackStore((state) => state.playing);
  const toggle = usePlaybackStore((state) => state.toggle);
  const seek = usePlaybackStore((state) => state.seek);

  const timelineMode = useLayoutStore((state) => state.timelineMode);
  const setTimelineMode = useLayoutStore((state) => state.setTimelineMode);

  const reel = useMemo(() => reelDuration(buildReelClips(scenes)), [scenes]);
  const total = timelineMode === 'reel' ? reel : (asset?.durationSeconds ?? 0);

  // The playhead advances every frame: update the timecode through a ref
  // instead of re-rendering the pane on each tick.
  const shownRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const render = (time: number) => {
      const element = shownRef.current;
      if (element) element.textContent = formatTimecode(Math.min(time, total || time));
    };
    render(usePlaybackStore.getState().time);
    return usePlaybackStore.subscribe((state, previous) => {
      if (state.time !== previous.time) render(state.time);
    });
  }, [total]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0c0d0b]">
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        {asset ? (
          <div
            className={cn(
              'relative max-h-full rounded-clip border border-[#2f362f]',
              format === 'vertical'
                ? 'aspect-[9/16] h-full max-h-[366px]'
                : 'aspect-video w-full max-w-[652px]',
            )}
            style={{ background: 'linear-gradient(160deg,#274a3a,#0f1d17)' }}
          >
            <div className="absolute inset-0 grid place-items-center px-4 text-center text-[12px] text-white/50">
              {asset.name}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center text-[12px] text-muted">
            <FilmStrip className="size-6" />
            Open a video to start.
          </div>
        )}
      </div>

      <div className="flex h-10 shrink-0 items-center gap-1 border-t border-line bg-panel px-3">
        <IconButton
          label="Previous frame"
          onClick={() => seek(usePlaybackStore.getState().time - 1)}
        >
          <SkipBack className="size-4" />
        </IconButton>
        <IconButton label={playing ? 'Pause' : 'Play'} active={playing} onClick={toggle}>
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </IconButton>
        <IconButton label="Next frame" onClick={() => seek(usePlaybackStore.getState().time + 1)}>
          <SkipForward className="size-4" />
        </IconButton>

        <span ref={shownRef} className="ml-2 font-mono text-[12px]" />
        <span className="font-mono text-[12px] text-muted">/ {formatTimecode(total)}</span>

        <div className="flex-1" />

        <div className="flex overflow-hidden rounded-control border border-control">
          <Segment
            active={timelineMode === 'source'}
            onClick={() => setTimelineMode('source')}
          >
            Source
          </Segment>
          <Segment active={timelineMode === 'reel'} onClick={() => setTimelineMode('reel')}>
            Reel
          </Segment>
        </div>

        <button
          type="button"
          onClick={() => setFormat(format === 'vertical' ? 'horizontal' : 'vertical')}
          className="ml-2 h-[26px] rounded-control border border-control bg-hover px-2.5 text-[12px] outline-none hover:bg-active"
        >
          {format === 'vertical' ? '9:16' : '16:9'}
        </button>
      </div>
    </div>
  );
}
