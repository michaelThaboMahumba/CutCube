import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { lazy, Suspense, useEffect, useState } from 'react';
import { TitleBar } from '@/app/shell/title-bar';
import { useAppCommands } from '@/commands/use-app-commands';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { useMenuEvents } from '@/hooks/use-menu-events';
import { useProjectAutosave } from '@/hooks/use-project-autosave';
import { useThemeSync } from '@/hooks/use-theme-sync';
import { setLogLevel } from '@/lib/logger';
import { restoreLastProject } from '@/lib/project-persistence';
import { isSupabaseConfigured } from '@/lib/supabase';
import { checkForUpdates } from '@/lib/updater';
import { useAuthStore } from '@/stores/auth';
import { usePreferencesStore } from '@/stores/preferences';
import { useProjectStore } from '@/stores/project';
import { useUIStore } from '@/stores/ui';

// Surfaces that are not needed for the first paint load on demand.
const WorkspaceView = lazy(() =>
  import('@/views/workspace-view').then((module) => ({ default: module.WorkspaceView })),
);
const LaunchView = lazy(() =>
  import('@/views/launch-view').then((module) => ({ default: module.LaunchView })),
);
const SettingsScreen = lazy(() =>
  import('@/screens/settings-screen').then((module) => ({ default: module.SettingsScreen })),
);
const ReleaseNotesScreen = lazy(() =>
  import('@/screens/release-notes-screen').then((module) => ({
    default: module.ReleaseNotesScreen,
  })),
);
const CommandPalette = lazy(() =>
  import('@/components/command-palette').then((module) => ({ default: module.CommandPalette })),
);
const PreferencesDialog = lazy(() =>
  import('@/components/preferences-dialog').then((module) => ({
    default: module.PreferencesDialog,
  })),
);
const ExportDialog = lazy(() =>
  import('@/features/export/components/export-dialog').then((module) => ({
    default: module.ExportDialog,
  })),
);
const AboutDialog = lazy(() =>
  import('@/app/dialogs/about-dialog').then((module) => ({ default: module.AboutDialog })),
);
const BugReportDialog = lazy(() =>
  import('@/app/dialogs/bug-report-dialog').then((module) => ({ default: module.BugReportDialog })),
);
const AuthDialog = lazy(() =>
  import('@/app/dialogs/auth-dialog').then((module) => ({ default: module.AuthDialog })),
);

const isSettingsWindow = isTauri() && getCurrentWindow().label === 'settings';
const isReleaseNotesWindow = isTauri() && getCurrentWindow().label === 'release-notes';

/** App-coloured placeholder so no white frame flashes before a chunk loads. */
function ShellFallback() {
  return <div className="h-screen bg-app" />;
}

function AppShell() {
  const logLevel = usePreferencesStore((state) => state.preferences.logLevel);
  const preferencesLoaded = usePreferencesStore((state) => state.loaded);
  const autoCheckUpdates = usePreferencesStore((state) => state.preferences.autoCheckUpdates);
  const openLastProject = usePreferencesStore((state) => state.preferences.openLastProject);
  const hasProject = useProjectStore((state) => state.assets.length > 0);
  const view = useProjectStore((state) => state.view);
  const [startupReady, setStartupReady] = useState(isSettingsWindow || isReleaseNotesWindow);

  const paletteOpen = useUIStore((state) => state.paletteOpen);
  const preferencesOpen = useUIStore((state) => state.preferencesOpen);
  const aboutOpen = useUIStore((state) => state.aboutOpen);
  const bugReportOpen = useUIStore((state) => state.bugReportOpen);
  const authOpen = useUIStore((state) => state.authOpen);
  const exportDialogOpen = useProjectStore((state) => state.exportDialogOpen);

  useAppCommands();
  useHotkeys();
  useMenuEvents();
  useProjectAutosave();

  useEffect(() => {
    void usePreferencesStore.getState().load();
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    void useAuthStore
      .getState()
      .init()
      .then(() => {
        if (!cancelled && !useAuthStore.getState().session) {
          useUIStore.getState().setAuthOpen(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setLogLevel(logLevel);
  }, [logLevel]);

  useEffect(() => {
    if (!preferencesLoaded || !autoCheckUpdates) return;
    const timeout = window.setTimeout(() => {
      void checkForUpdates({ silent: true });
    }, 2000);
    return () => window.clearTimeout(timeout);
  }, [preferencesLoaded, autoCheckUpdates]);

  useEffect(() => {
    if (isSettingsWindow || isReleaseNotesWindow || !preferencesLoaded) return;
    if (!openLastProject || useProjectStore.getState().assets.length > 0) {
      setStartupReady(true);
      return;
    }

    let cancelled = false;
    let stopVerification: (() => void) | undefined;

    void restoreLastProject()
      .then((restored) => {
        if (!restored || cancelled) return;

        // Probing the media is not needed for the first paint: verify once idle.
        if (typeof window.requestIdleCallback === 'function') {
          const handle = window.requestIdleCallback(() => {
            void useProjectStore.getState().verifyAssets();
          });
          stopVerification = () => window.cancelIdleCallback(handle);
        } else {
          const timeout = window.setTimeout(() => {
            void useProjectStore.getState().verifyAssets();
          }, 500);
          stopVerification = () => window.clearTimeout(timeout);
        }
      })
      .finally(() => {
        if (!cancelled) setStartupReady(true);
      });

    return () => {
      cancelled = true;
      stopVerification?.();
    };
  }, [preferencesLoaded, openLastProject]);

  if (isSettingsWindow) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-app text-ink">
        <TitleBar title="Settings" />
        <main className="min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={null}>
            <SettingsScreen />
          </Suspense>
        </main>
        <Suspense fallback={null}>
          {aboutOpen && <AboutDialog />}
          {bugReportOpen && <BugReportDialog />}
          {authOpen && <AuthDialog />}
        </Suspense>
      </div>
    );
  }

  if (isReleaseNotesWindow) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-app text-ink">
        <TitleBar title="Release notes" />
        <main className="min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={null}>
            <ReleaseNotesScreen />
          </Suspense>
        </main>
      </div>
    );
  }

  if (view === 'settings') {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-app text-ink">
        <TitleBar
          title="Settings"
          primaryAction={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => useProjectStore.getState().setView('launch')}
            >
              Back
            </Button>
          }
        />
        <main className="min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={null}>
            <SettingsScreen />
          </Suspense>
        </main>
      </div>
    );
  }

  return (
    <>
      <Suspense fallback={<ShellFallback />}>
        {!startupReady ? <ShellFallback /> : hasProject ? <WorkspaceView /> : <LaunchView />}
      </Suspense>
      <Suspense fallback={null}>
        {paletteOpen && <CommandPalette />}
        {preferencesOpen && <PreferencesDialog />}
        {exportDialogOpen && <ExportDialog />}
        {aboutOpen && <AboutDialog />}
        {bugReportOpen && <BugReportDialog />}
        {authOpen && <AuthDialog />}
      </Suspense>
      <Toaster position="bottom-right" />
    </>
  );
}

export default function App() {
  useThemeSync();
  return (
    <TooltipProvider>
      <AppShell />
    </TooltipProvider>
  );
}
