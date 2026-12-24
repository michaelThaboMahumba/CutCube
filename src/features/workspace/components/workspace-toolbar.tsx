import {
  Cursor,
  Magnet,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Scissors,
} from '@phosphor-icons/react';
import { useMemo } from 'react';
import { ToolBar } from '@/app/shell/tool-bar';
import { IconButton, Separator } from '@/components/shared/controls';
import { formatTimecode } from '@/lib/format';
import { buildReelClips, reelDuration, sourceTimeAt } from '@/lib/reel';
import { useLayoutStore } from '@/stores/layout';
import { usePlaybackStore } from '@/stores/playback';
import { useProjectStore } from '@/stores/project';

const TARGET_SECONDS = 60;

export function WorkspaceToolbar() {
  const snapping = useLayoutStore((state) => state.snapping);
  const toggleSnapping = useLayoutStore((state) => state.toggleSnapping);
  const zoom = useLayoutStore((state) => state.zoom);
  const zoomIn = useLayoutStore((state) => state.zoomIn);
  const zoomOut = useLayoutStore((state) => state.zoomOut);
  const timelineMode = useLayoutStore((state) => state.timelineMode);

  const scenes = useProjectStore((state) => state.scenes);
  const splitActiveScene = useProjectStore((state) => state.splitActiveScene);

  const clips = useMemo(() => buildReelClips(scenes), [scenes]);
  const reel = useMemo(() => reelDuration(clips), [clips]);
  const targetProgress = Math.min(100, (reel / TARGET_SECONDS) * 100);

  const splitAtPlayhead = () => {
    const time = usePlaybackStore.getState().time;
    const sourceTime = timelineMode === 'reel' ? sourceTimeAt(clips, time) : time;
    if (sourceTime === null) {
      useProjectStore.setState({ status: 'Nothing to split yet.' });
      return;
    }
    splitActiveScene(sourceTime);
  };

  return (
    <ToolBar>
      <IconButton label="Select tool" active>
        <Cursor className="size-4" />
      </IconButton>
      <IconButton label="Split at playhead" onClick={splitAtPlayhead}>
        <Scissors className="size-4" />
      </IconButton>

      <Separator />

      <IconButton
        label={snapping ? 'Snapping on' : 'Snapping off'}
        active={snapping}
        onClick={toggleSnapping}
      >
        <Magnet className="size-4" />
      </IconButton>

      <div className="flex-1" />

      <span className="mr-2 text-[12px] text-muted">Reel</span>
      <span className="font-mono text-[12px]">{formatTimecode(reel)}</span>
      <span className="mx-2 text-[12px] text-muted">
        of {formatTimecode(TARGET_SECONDS)} target
      </span>
      <span className="h-1 w-24 overflow-hidden rounded-[2px] bg-line">
        <span className="block h-full rounded-[2px] bg-accent" style={{ width: `${targetProgress}%` }} />
      </span>

      <Separator />

      <IconButton label="Zoom out" onClick={zoomOut} disabled={zoom <= 1}>
        <MagnifyingGlassMinus className="size-4" />
      </IconButton>
      <IconButton label="Zoom in" onClick={zoomIn} disabled={zoom >= 4}>
        <MagnifyingGlassPlus className="size-4" />
      </IconButton>
    </ToolBar>
  );
}
