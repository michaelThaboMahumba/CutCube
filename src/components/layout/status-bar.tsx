import {
  ArrowUpRight,
  CheckCircle,
  Clock,
  Cloud,
  Coins,
  Desktop,
  DotsThree,
  DownloadSimple,
  Gear,
  WarningCircle,
  WifiHigh,
  WifiSlash,
  WifiX,
  X,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useConnection, type ConnectionInfo, type ConnectionState } from '@/hooks/use-connection';
import { APP_VERSION } from '@/lib/app-info';
import { saveProjectNow } from '@/lib/project-persistence';
import { openSettings } from '@/lib/settings-window';
import { isSupabaseConfigured } from '@/lib/supabase';
import { checkForUpdates } from '@/lib/updater';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { usePreferencesStore } from '@/stores/preferences';
import { useProjectStore } from '@/stores/project';
import { useUpdateStore } from '@/stores/updates';

const CONNECTION: Record<
  ConnectionState,
  { label: string; tone: string; Icon: typeof WifiHigh }
> = {
  online: { label: 'Online', tone: 'text-primary', Icon: WifiHigh },
  slow: { label: 'Slow', tone: 'text-amber-400', Icon: WifiHigh },
  'ai-unreachable': { label: 'AI unreachable', tone: 'text-amber-400', Icon: WifiX },
  offline: { label: 'Offline', tone: 'text-destructive', Icon: WifiSlash },
};

const SERVICE_TONE: Record<string, string> = {
  ok: 'bg-primary',
  slow: 'bg-amber-400',
  down: 'bg-destructive',
  unavailable: 'bg-muted-foreground',
};

function Divider() {
  return <span aria-hidden className="h-3 w-px shrink-0 bg-border" />;
}

function ConnectionStatus({ info }: { info: ConnectionInfo }) {
  const { label, tone, Icon } = CONNECTION[info.state];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Connection: ${label}. Show details`}
          className={cn(
            'flex h-6 shrink-0 items-center gap-1.5 rounded px-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50',
            tone,
          )}
        >
          <Icon className="size-3.5" weight="regular" />
          <span className="hidden sm:inline">{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80">
        <div className="text-xs font-medium">Connection</div>
        <div className="mt-2 space-y-1.5">
          {info.services.map((service) => (
            <div key={service.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className={cn('size-1.5 shrink-0 rounded-full', SERVICE_TONE[service.state])}
                />
                <span className="truncate">{service.name}</span>
              </span>
              <span className="shrink-0 text-muted-foreground">
                {service.detail ??
                  (service.latencyMs !== null ? `${service.latencyMs} ms` : 'Unknown')}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-2 border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">
          {info.checkedAt
            ? `Last checked ${new Date(info.checkedAt).toLocaleTimeString()}`
            : 'Not checked yet'}
          {info.state === 'offline' && ' · Editing and local AI still work offline.'}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function AiModeControl({ info }: { info: ConnectionInfo }) {
  const mode = usePreferencesStore((state) => state.preferences.aiMode);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const session = useAuthStore((state) => state.session);

  const networkUp = info.state === 'online' || info.state === 'slow';
  const cloudAvailable = networkUp && isSupabaseConfigured && Boolean(session);

  const reason = !networkUp
    ? 'Cloud AI needs an internet connection.'
    : !isSupabaseConfigured
      ? 'Cloud AI isn’t set up in this build.'
      : !session
        ? 'Sign in to use Cloud AI.'
        : null;

  const chooseCloud = () => {
    if (!cloudAvailable) {
      toast('Cloud AI unavailable', { description: reason ?? 'Try again later.' });
      return;
    }
    void setPreference('aiMode', 'cloud');
  };

  return (
    <div
      role="group"
      aria-label="AI mode"
      className="flex h-6 shrink-0 items-center gap-0.5 rounded-full border border-border p-0.5"
    >
      <button
        type="button"
        aria-pressed={mode === 'local'}
        onClick={() => void setPreference('aiMode', 'local')}
        className={cn(
          'flex h-5 items-center gap-1 rounded-full px-1.5 text-[10px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          mode === 'local'
            ? 'bg-primary/15 text-primary'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <Desktop className="size-3" />
        Local
      </button>
      <button
        type="button"
        aria-pressed={mode === 'cloud'}
        aria-disabled={!cloudAvailable}
        title={reason ?? 'Use cloud AI'}
        onClick={chooseCloud}
        className={cn(
          'flex h-5 items-center gap-1 rounded-full px-1.5 text-[10px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          mode === 'cloud'
            ? 'bg-primary/15 text-primary'
            : cloudAvailable
              ? 'text-muted-foreground hover:text-foreground'
              : 'text-muted-foreground/50',
        )}
      >
        <Cloud className="size-3" />
        Cloud
      </button>
    </div>
  );
}

interface UsageInfo {
  percent: number;
  used: number;
  limit: number;
  resetAt: string;
  plan: string;
}

// Filled in by the billing service once it exists. Until then usage is
// explicitly unavailable rather than a made-up zero.
const usage: UsageInfo | null = null;

function usageTone(percent: number) {
  if (percent >= 100) return 'text-destructive';
  if (percent >= 80) return 'text-amber-400';
  return 'text-primary';
}

function UsageButton() {
  const mode = usePreferencesStore((state) => state.preferences.aiMode);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={usage ? `AI usage ${usage.percent} percent` : 'AI usage unavailable'}
          className="flex h-6 items-center gap-1.5 rounded px-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Coins className={cn('size-3.5', usage ? usageTone(usage.percent) : 'text-muted-foreground')} />
          {usage ? (
            <>
              <span>{usage.percent}%</span>
              <span className="h-1 w-10 overflow-hidden rounded-full bg-border">
                <span
                  className={cn(
                    'block h-full',
                    usage.percent >= 100
                      ? 'bg-destructive'
                      : usage.percent >= 80
                        ? 'bg-amber-400'
                        : 'bg-primary',
                  )}
                  style={{ width: `${usage.percent}%` }}
                />
              </span>
            </>
          ) : (
            <span className="hidden md:inline">Usage unavailable</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="w-72">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium">AI usage</span>
          <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px]">Free</span>
        </div>

        {usage ? (
          <>
            <div className="mt-2 text-sm">
              {usage.used} of {usage.limit} credits used
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-border">
              <div
                className={cn(
                  'h-full',
                  usage.percent >= 100
                    ? 'bg-destructive'
                    : usage.percent >= 80
                      ? 'bg-amber-400'
                      : 'bg-primary',
                )}
                style={{ width: `${usage.percent}%` }}
              />
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">Resets {usage.resetAt}</div>
          </>
        ) : (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Cloud usage isn’t available yet. It will appear here once billing is connected.
          </p>
        )}

        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          {mode === 'local'
            ? 'You are using Local AI: local work doesn’t count against cloud usage.'
            : 'Cloud AI uses credits from your plan.'}
        </p>

        <button
          type="button"
          onClick={() => void openSettings()}
          className="mt-2 flex w-full items-center justify-between rounded-md px-1.5 py-1 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          Manage plan and billing
          <ArrowUpRight className="size-3" />
        </button>
      </PopoverContent>
    </Popover>
  );
}

function PlanBadge() {
  return (
    <span className="hidden rounded-full border border-border px-1.5 text-[10px] md:inline">
      Free
    </span>
  );
}

function SaveState() {
  const saveState = useProjectStore((state) => state.saveState);
  const autosave = usePreferencesStore((state) => state.preferences.autosave);

  if (!autosave) {
    return (
      <span className="hidden items-center gap-1 text-muted-foreground md:flex">
        <Clock className="size-3.5" /> Autosave off
      </span>
    );
  }

  return (
    <>
      {saveState === 'saving' && (
        <span className="hidden items-center gap-1 md:flex" aria-live="polite">
          <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground" />
          Saving…
        </span>
      )}
      {saveState === 'saved' && (
        <span className="hidden items-center gap-1 md:flex">
          <CheckCircle className="size-3.5 text-primary" /> Saved
        </span>
      )}
      {saveState === 'failed' && (
        <span className="flex items-center gap-1 text-destructive">
          <WarningCircle className="size-3.5" /> Save failed
          <button
            type="button"
            onClick={() => saveProjectNow()}
            className="rounded px-1 underline underline-offset-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            Retry
          </button>
        </span>
      )}
    </>
  );
}

function JobStatus() {
  const phase = useProjectStore((state) => state.phase);
  const analysisProgress = useProjectStore((state) => state.analysisProgress);
  const exportProgress = useProjectStore((state) => state.exportProgress);
  const movieName = useProjectStore((state) => state.movieName);
  const setStep = useProjectStore((state) => state.setStep);
  const cancelAnalysis = useProjectStore((state) => state.cancelAnalysis);
  const cancelExport = useProjectStore((state) => state.cancelExport);
  const [confirming, setConfirming] = useState(false);

  const job =
    phase === 'analyzing'
      ? { name: 'Finding scenes', progress: analysisProgress, step: 'scenes' as const }
      : phase === 'exporting'
        ? { name: 'Exporting reel', progress: exportProgress, step: 'format' as const }
        : null;

  if (!job) return null;

  return (
    <>
      <div className="flex min-w-0 items-center gap-0.5 rounded">
        <button
          type="button"
          onClick={() => setStep(job.step)}
          aria-label={`${job.name}, ${Math.round(job.progress)} percent. Open project.`}
          className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Clock className="size-3.5 shrink-0" />
          <span className="hidden max-w-36 truncate sm:inline">
            {job.name}
            {movieName ? ` · ${movieName}` : ''}
          </span>
          <span className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-border">
            <span
              className="block h-full bg-primary transition-[width]"
              style={{ width: `${job.progress}%` }}
            />
          </span>
          <span className="shrink-0">{Math.round(job.progress)}%</span>
        </button>
        <button
          type="button"
          aria-label={`Cancel ${job.name}`}
          onClick={() => setConfirming(true)}
          className="grid size-5 place-items-center rounded text-muted-foreground outline-none hover:bg-destructive/20 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <X className="size-3" />
        </button>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Cancel this job?</DialogTitle>
            <DialogDescription>
              {job.name} will stop. Work that already finished is kept.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Keep running
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (phase === 'analyzing') void cancelAnalysis();
                else cancelExport();
                setConfirming(false);
              }}
            >
              Cancel job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Warnings() {
  const readyVersion = useUpdateStore((state) => state.readyVersion);
  const error = useProjectStore((state) => state.error);
  const movieMissing = Boolean(error?.startsWith('Could not open'));

  return (
    <>
      {readyVersion && (
        <button
          type="button"
          onClick={() => void checkForUpdates()}
          title={`Version ${readyVersion} is ready to install`}
          className="flex items-center gap-1 rounded px-1 text-amber-400 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <DownloadSimple className="size-3.5" /> Update ready
        </button>
      )}
      {movieMissing && (
        <span className="flex items-center gap-1 text-destructive" title={error ?? undefined}>
          <WarningCircle className="size-3.5" /> Movie missing
        </span>
      )}
    </>
  );
}

function SettingsButton() {
  return (
    <button
      type="button"
      aria-label="Open settings"
      onClick={() => void openSettings()}
      className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <Gear className="size-3.5" />
    </button>
  );
}

function OverflowMenu() {
  const isProject = useProjectStore((state) => state.view === 'editor');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More status items"
          className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 md:hidden"
        >
          <DotsThree className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-44">
        <DropdownMenuLabel>Version {APP_VERSION}</DropdownMenuLabel>
        <DropdownMenuLabel>Plan: Free</DropdownMenuLabel>
        <DropdownMenuLabel>Usage unavailable</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isProject && (
          <DropdownMenuItem onSelect={() => saveProjectNow()}>Save now</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void openSettings()}>Settings</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function StatusBar() {
  const view = useProjectStore((state) => state.view);
  const connection = useConnection();
  const isProject = view === 'editor';

  return (
    <footer
      aria-label="Status bar"
      className="flex h-7 shrink-0 items-center gap-1 border-t border-border bg-titlebar px-2 text-[11px] text-muted-foreground"
    >
      <ConnectionStatus info={connection} />
      <Divider />
      <AiModeControl info={connection} />

      <div className="flex min-w-0 flex-1 items-center justify-center gap-2 overflow-hidden px-2">
        {isProject && <SaveState />}
        <JobStatus />
        <Warnings />
      </div>

      <div className="hidden items-center gap-1 md:flex">
        <UsageButton />
        {!isProject && <PlanBadge />}
        <span className="px-1">v{APP_VERSION}</span>
      </div>

      <SettingsButton />
      <OverflowMenu />
    </footer>
  );
}
