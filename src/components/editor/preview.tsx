import { Film, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTimecode } from '@/lib/format';
import { cn } from '@/lib/utils';
import { usePlaybackStore } from '@/stores/playback';
import { useProjectStore } from '@/stores/project';

export function Preview() {
  const movieName = useProjectStore((state) => state.movieName);
  const format = useProjectStore((state) => state.format);
  const time = usePlaybackStore((state) => state.time);
  const playing = usePlaybackStore((state) => state.playing);
  const toggle = usePlaybackStore((state) => state.toggle);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-[#050605]">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3 text-xs text-muted-foreground">
        <Film className="size-3.5" />
        <span className="truncate">{movieName ?? 'No movie open'}</span>
        <span className="ml-auto font-mono">{formatTimecode(time)}</span>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        <div
          className={cn(
            'relative flex max-h-full items-center justify-center rounded-md border border-border/70 bg-[#0b0f0b]',
            format === 'vertical' ? 'aspect-[9/16] h-full' : 'aspect-video w-full max-w-3xl',
          )}
        >
          <div className="px-6 text-center text-xs text-muted-foreground/60">
            <div>Scene preview</div>
            <div className="mt-1">Playback will appear here.</div>
          </div>
          {playing && (
            <span className="absolute top-2 right-2 rounded-full bg-primary/20 px-2 py-0.5 text-[10px] text-primary">
              Playing
            </span>
          )}
        </div>
      </div>

      <div className="flex h-10 shrink-0 items-center gap-2 border-t border-border px-3">
        <Button size="icon" variant="ghost" onClick={toggle} aria-label="Play or pause">
          {playing ? <Pause /> : <Play />}
        </Button>
        <span className="font-mono text-[11px] text-muted-foreground">{formatTimecode(time)}</span>
        <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
          {format === 'vertical' ? '9:16' : '16:9'}
        </span>
      </div>
    </div>
  );
}
