import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { AboutDialog } from '@/app/dialogs/about-dialog';
import { BugReportDialog } from '@/app/dialogs/bug-report-dialog';
import { TitleBar } from '@/app/shell/title-bar';
import { useAppCommands } from '@/commands/use-app-commands';
import { CommandPalette } from '@/components/command-palette';
import { PreferencesDialog } from '@/components/preferences-dialog';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ExportDialog } from '@/features/export/components/export-dialog';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { useMenuEvents } from '@/hooks/use-menu-events';
import { useProjectAutosave } from '@/hooks/use-project-autosave';
import { setLogLevel } from '@/lib/logger';
import { restoreLastProject } from '@/lib/project-persistence';
import { checkForUpdates } from '@/lib/updater';
import { SettingsScreen } from '@/screens/settings-screen';
import { useAuthStore } from '@/stores/auth';
import { usePreferencesStore } from '@/stores/preferences';
import { useProjectStore } from '@/stores/project';
import { WorkspaceView } from '@/views/workspace-view';

const isSettingsWindow = isTauri() && getCurrentWindow().label === 'settings';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

function AppShell() {
  const logLevel = usePreferencesStore((state) => state.preferences.logLevel);
  const preferencesLoaded = usePreferencesStore((state) => state.loaded);
  const autoCheckUpdates = usePreferencesStore((state) => state.preferences.autoCheckUpdates);
  const openLastProject = usePreferencesStore((state) => state.preferences.openLastProject);

  useAppCommands();
  useHotkeys();
  useMenuEvents();
  useProjectAutosave();

  useEffect(() => {
    void usePreferencesStore.getState().load();
    void useAuthStore.getState().init();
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
    if (isSettingsWindow || !preferencesLoaded || !openLastProject) return;
    if (useProjectStore.getState().moviePath) return;
    if (!restoreLastProject()) return;

    const path = useProjectStore.getState().moviePath;
    if (path && isTauri()) {
      void invoke('movie_info', { path }).catch(() => {
        useProjectStore.setState({
          phase: 'error',
          error: 'The movie for the last project is missing.',
          status: 'Movie file missing',
        });
      });
    }
  }, [preferencesLoaded, openLastProject]);

  if (isSettingsWindow) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-app text-ink">
        <TitleBar title="Settings" />
        <main className="min-h-0 flex-1 overflow-hidden">
          <SettingsScreen />
        </main>
        <AboutDialog />
        <BugReportDialog />
      </div>
    );
  }

  return (
    <>
      <WorkspaceView />
      <CommandPalette />
      <PreferencesDialog />
      <ExportDialog />
      <AboutDialog />
      <BugReportDialog />
      <Toaster position="bottom-right" />
    </>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppShell />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
