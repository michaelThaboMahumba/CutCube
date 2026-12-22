import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { useAppCommands } from '@/commands/use-app-commands';
import { CommandPalette } from '@/components/command-palette';
import { ExportDialog } from '@/components/editor/export-dialog';
import { EditorToolbar } from '@/components/editor/editor-toolbar';
import { PreferencesDialog } from '@/components/preferences-dialog';
import { StatusBar } from '@/components/layout/status-bar';
import { Titlebar } from '@/components/layout/titlebar';
import { WorkflowSidebar } from '@/components/layout/workflow-sidebar';
import { Toaster } from '@/components/ui/sonner';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { useMenuEvents } from '@/hooks/use-menu-events';
import { useProjectAutosave } from '@/hooks/use-project-autosave';
import { useTheme } from '@/hooks/use-theme';
import { setLogLevel } from '@/lib/logger';
import { restoreLastProject } from '@/lib/project-persistence';
import { checkForUpdates } from '@/lib/updater';
import { EditorScreen } from '@/screens/editor-screen';
import { LaunchScreen } from '@/screens/launch-screen';
import { SettingsScreen } from '@/screens/settings-screen';
import { useAuthStore } from '@/stores/auth';
import { usePreferencesStore } from '@/stores/preferences';
import { useProjectStore } from '@/stores/project';
import { useUIStore } from '@/stores/ui';

const isSettingsWindow = isTauri() && getCurrentWindow().label === 'settings';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

function SettingsToolbar() {
  return (
    <div className="flex h-[50px] shrink-0 items-center border-b border-border bg-card px-3.5 text-[15px] text-foreground">
      Settings
    </div>
  );
}

function AppShell() {
  const view = useProjectStore((state) => state.view);
  const leftSidebarOpen = useUIStore((state) => state.leftSidebarOpen);
  const logLevel = usePreferencesStore((state) => state.preferences.logLevel);
  const preferencesLoaded = usePreferencesStore((state) => state.loaded);
  const openLastProject = usePreferencesStore((state) => state.preferences.openLastProject);
  const autoCheckUpdates = usePreferencesStore((state) => state.preferences.autoCheckUpdates);

  useAppCommands();
  useHotkeys();
  useMenuEvents();
  useTheme();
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
      <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
        <Titlebar showMenu={false} />
        <main className="min-h-0 flex-1">
          <SettingsScreen />
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <Titlebar />
      {view === 'editor' && <EditorToolbar />}
      {view === 'settings' && <SettingsToolbar />}

      <div className="flex min-h-0 flex-1">
        {view === 'editor' && leftSidebarOpen && <WorkflowSidebar />}
        <main className="min-w-0 flex-1">
          {view === 'launch' && <LaunchScreen />}
          {view === 'editor' && <EditorScreen />}
          {view === 'settings' && <SettingsScreen />}
        </main>
      </div>

      <StatusBar />
      <CommandPalette />
      <PreferencesDialog />
      <ExportDialog />
      <Toaster position="bottom-right" />
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppShell />
    </QueryClientProvider>
  );
}
