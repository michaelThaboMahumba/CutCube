import { Desktop } from '@phosphor-icons/react';
import { WifiBars } from '@/components/shared/wifi-bars';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useConnection } from '@/hooks/use-connection';
import { APP_VERSION } from '@/lib/app-info';
import { usePreferencesStore } from '@/stores/preferences';
import { useProjectStore } from '@/stores/project';

export function StatusBar() {
  const phase = useProjectStore((state) => state.phase);
  const analysisProgress = useProjectStore((state) => state.analysisProgress);
  const exportProgress = useProjectStore((state) => state.exportProgress);
  const saveState = useProjectStore((state) => state.saveState);
  const moviePath = useProjectStore((state) => state.moviePath);
  const aiMode = usePreferencesStore((state) => state.preferences.aiMode);
  const connection = useConnection();

  const job =
    phase === 'analyzing'
      ? `Finding scenes · ${analysisProgress}%`
      : phase === 'exporting'
        ? `Exporting · ${exportProgress}%`
        : moviePath
          ? 'Ready'
          : 'No movie open';

  const online = connection.state !== 'offline';
  const connectionHint =
    connection.state === 'online'
      ? 'Connected to CutCube services'
      : connection.state === 'slow'
        ? 'Slow connection. Cloud features may take longer'
        : connection.state === 'ai-unreachable'
          ? 'Cloud AI is unavailable. You can still edit'
          : 'No internet. Editing still works on this computer';

  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-line bg-bar px-3 text-[12px] text-ink/90">
      <span className="truncate">{job}</span>

      <span className="flex-1 text-center">
        {saveState === 'saving' ? 'Saving…' : saveState === 'failed' ? 'Save failed' : 'Saved'}
      </span>

      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            aria-label={connectionHint}
            className="flex items-center gap-1.5 rounded-control px-1 outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            <WifiBars state={connection.state} />
            {online ? 'Online' : 'Offline · local'}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">{connectionHint}</TooltipContent>
      </Tooltip>

      <span className="flex items-center gap-1.5">
        <Desktop className="size-3.5" />
        {aiMode === 'cloud' ? 'CutCube Cloud' : 'On this computer'}
      </span>

      <span className="font-mono text-muted">v{APP_VERSION}</span>
    </footer>
  );
}
