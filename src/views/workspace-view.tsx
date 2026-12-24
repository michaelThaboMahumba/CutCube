import { useEffect, useMemo } from 'react';
import { AppShell } from '@/app/app-shell';
import { ResizablePanel } from '@/app/shell/resizable-panel';
import { StatusBar } from '@/app/shell/status-bar';
import { LibraryPanel } from '@/features/library/components/library-panel';
import { FormatPanel } from '@/features/format/components/format-panel';
import { MixPanel } from '@/features/mix/components/mix-panel';
import { NarrationView } from '@/features/narration/components/narration-view';
import { PreviewPane } from '@/features/preview/components/preview-pane';
import { DecisionPanel } from '@/features/scenes/components/decision-panel';
import { SceneGrid } from '@/features/scenes/components/scene-grid';
import { TrimPanel } from '@/features/trim/components/trim-panel';
import { TimelineArea } from '@/features/timeline/components/timeline-area';
import { WorkspaceToolbar } from '@/features/workspace/components/workspace-toolbar';
import { usePlaybackTicker } from '@/hooks/use-playback-ticker';
import { buildReelClips, reelDuration } from '@/lib/reel';
import {
  LEFT_MAX,
  LEFT_MIN,
  RIGHT_MAX,
  RIGHT_MIN,
  useLayoutStore,
} from '@/stores/layout';
import { usePlaybackStore } from '@/stores/playback';
import { scenesForAsset } from '@/features/library/model/scene-filter';
import { activeAsset, useProjectStore } from '@/stores/project';

export function WorkspaceView() {
  const asset = useProjectStore(activeAsset);
  const scenes = useProjectStore((state) => state.scenes);
  const activeAssetId = useProjectStore((state) => state.activeAssetId);
  const keptScenes = useMemo(
    () => scenesForAsset(scenes, activeAssetId),
    [scenes, activeAssetId],
  );
  const phase = useProjectStore((state) => state.phase);
  const openExportDialog = useProjectStore((state) => state.openExportDialog);

  const leftWidth = useLayoutStore((state) => state.leftWidth);
  const rightWidth = useLayoutStore((state) => state.rightWidth);
  const setLeftWidth = useLayoutStore((state) => state.setLeftWidth);
  const setRightWidth = useLayoutStore((state) => state.setRightWidth);
  const timelineMode = useLayoutStore((state) => state.timelineMode);
  const centerMode = useLayoutStore((state) => state.centerMode);

  const total = useMemo(
    () =>
      timelineMode === 'reel'
        ? reelDuration(buildReelClips(scenes))
        : (asset?.durationSeconds ?? 0),
    [timelineMode, scenes, asset?.durationSeconds],
  );

  usePlaybackTicker();

  useEffect(() => {
    usePlaybackStore.getState().setDuration(total);
  }, [total]);

  const canExport = phase === 'ready' || phase === 'exported';

  return (
    <AppShell
      title={asset?.name ?? 'CutCube'}
      subtitle={
        keptScenes.length > 0
          ? `${keptScenes.length} ${keptScenes.length === 1 ? 'scene' : 'scenes'}`
          : undefined
      }
      primaryAction={
        <button
          type="button"
          disabled={!canExport}
          onClick={openExportDialog}
          className="h-7 rounded-control bg-accent px-3.5 text-[13px] font-semibold text-accent-ink outline-none hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Export
        </button>
      }
      toolbar={<WorkspaceToolbar />}
      statusBar={<StatusBar />}
    >
      <div className="flex min-h-0 flex-1">
        <ResizablePanel
          side="left"
          width={leftWidth}
          min={LEFT_MIN}
          max={LEFT_MAX}
          onWidthChange={setLeftWidth}
        >
          <LibraryPanel />
        </ResizablePanel>

        {centerMode === 'scenes' ? (
          <SceneGrid />
        ) : centerMode === 'narration' ? (
          <NarrationView />
        ) : (
          <PreviewPane />
        )}

        <ResizablePanel
          side="right"
          width={rightWidth}
          min={RIGHT_MIN}
          max={RIGHT_MAX}
          onWidthChange={setRightWidth}
        >
          {centerMode === 'trim' ? (
            <TrimPanel />
          ) : centerMode === 'mix' ? (
            <MixPanel />
          ) : centerMode === 'format' ? (
            <FormatPanel />
          ) : (
            <DecisionPanel />
          )}
        </ResizablePanel>
      </div>

      <TimelineArea />
    </AppShell>
  );
}
