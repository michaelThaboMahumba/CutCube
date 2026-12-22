import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { Timeline } from '@/components/editor/timeline';
import { Button } from '@/components/ui/button';
import { pickAndOpenMovie } from '@/lib/open-movie';
import { notify } from '@/lib/notifications';
import { useProjectStore } from '@/stores/project';

export function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <div className="text-[17px] text-foreground">No movie is open</div>
      <div className="text-[13px] text-muted-foreground">Open a movie file to begin.</div>
      <Button onClick={() => void pickAndOpenMovie()}>Open movie</Button>
    </div>
  );
}

export function LoadingState() {
  const movieName = useProjectStore((state) => state.movieName);
  const loadingProgress = useProjectStore((state) => state.loadingProgress);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3.5">
      <div className="text-[15px] text-foreground">Reading {movieName}</div>
      <div className="h-1.5 w-[360px] overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-primary transition-all duration-200"
          style={{ width: `${loadingProgress}%` }}
        />
      </div>
      <div className="text-xs text-muted-foreground">
        Checking the file. This takes a few seconds.
      </div>
    </div>
  );
}

export function AnalyzingState() {
  const scenes = useProjectStore((state) => state.scenes);
  const analysisProgress = useProjectStore((state) => state.analysisProgress);
  const cancelAnalysis = useProjectStore((state) => state.cancelAnalysis);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5 p-[18px]">
      <div className="flex items-center gap-3">
        <div className="text-[15px] text-foreground">Finding scenes</div>
        <Button size="sm" variant="secondary" onClick={() => void cancelAnalysis()}>
          Cancel
        </Button>
      </div>
      <div className="text-[13px] text-muted-foreground">
        Reading the movie and marking scene breaks. {scenes.length} scenes found so far.
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-primary transition-all duration-200"
          style={{ width: `${analysisProgress}%` }}
        />
      </div>
      <Timeline />
    </div>
  );
}

export function CancelledState() {
  const retryAnalysis = useProjectStore((state) => state.retryAnalysis);
  const goLaunch = useProjectStore((state) => state.goLaunch);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <div className="text-[17px] text-foreground">Scene detection cancelled</div>
      <div className="text-[13px] text-muted-foreground">Nothing was changed.</div>
      <div className="flex gap-2.5">
        <Button onClick={() => void retryAnalysis()}>Try again</Button>
        <Button variant="secondary" onClick={goLaunch}>
          Back to start
        </Button>
      </div>
    </div>
  );
}

export function ErrorState() {
  const error = useProjectStore((state) => state.error);
  const dismissError = useProjectStore((state) => state.dismissError);
  const hasScenes = useProjectStore((state) => state.scenes.length > 0);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <div className="text-[17px] text-foreground">This file could not be opened</div>
      <div className="max-w-[360px] text-[13px] leading-relaxed text-muted-foreground">
        {error ?? 'Try an MP4 or MOV file. If it still fails, the file may be damaged.'}
      </div>
      <div className="flex gap-2.5">
        <Button onClick={() => void pickAndOpenMovie()}>Choose another file</Button>
        {hasScenes && (
          <Button variant="secondary" onClick={dismissError}>
            Back to project
          </Button>
        )}
      </div>
    </div>
  );
}

export function ExportProgressState() {
  const progress = useProjectStore((state) => state.exportProgress);
  const format = useProjectStore((state) => state.exportFormat);
  const cancelExport = useProjectStore((state) => state.cancelExport);

  const formatLabel = format === 'vertical' ? 'Vertical 9:16' : 'Horizontal 16:9';
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3.5">
      <div className="text-base text-foreground">Exporting your project</div>
      <div className="h-2 w-[420px] max-w-[70vw] overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-primary transition-all duration-100"
          style={{ width: `${progress}%` }}
        />
      </div>
      <div className="text-[13px] text-muted-foreground">
        {progress}%. {formatLabel}. Rendering can take a while for a long movie.
      </div>
      <Button variant="secondary" onClick={cancelExport}>
        Cancel export
      </Button>
    </div>
  );
}

export function ExportDoneState() {
  const exportPath = useProjectStore((state) => state.exportPath);
  const exportVideoPath = useProjectStore((state) => state.exportVideoPath);
  const exportWarning = useProjectStore((state) => state.exportWarning);
  const openExportDialog = useProjectStore((state) => state.openExportDialog);

  const openFolder = async () => {
    if (!exportPath) return;
    try {
      await revealItemInDir(exportPath);
    } catch (error) {
      await notify({
        title: 'Could not open the folder',
        body: String(error),
        native: false,
      });
    }
  };

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3.5 text-center">
      <div className="grid size-14 place-items-center rounded-full bg-primary text-2xl font-semibold text-primary-foreground">
        ✓
      </div>
      <div className="text-[17px] text-foreground">Your project is ready</div>
      <div className="max-w-[420px] text-[13px] text-muted-foreground">
        {exportVideoPath
          ? 'Saved with the rendered reel, the edit, the script and the mix settings.'
          : 'Saved with the edit, the script and the mix settings.'}
      </div>
      {exportWarning && (
        <div className="max-w-[420px] rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {exportWarning}
        </div>
      )}
      {exportVideoPath && (
        <div className="max-w-[420px] truncate font-mono text-xs text-primary">
          {exportVideoPath}
        </div>
      )}
      {exportPath && (
        <div className="max-w-[420px] truncate font-mono text-xs text-muted-foreground">
          {exportPath}
        </div>
      )}
      <div className="flex gap-2.5">
        <Button onClick={() => void openFolder()} disabled={!exportPath}>
          Open folder
        </Button>
        <Button variant="secondary" onClick={openExportDialog}>
          Export another format
        </Button>
      </div>
    </div>
  );
}
