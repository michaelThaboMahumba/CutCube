import { useEffect } from 'react';
import { registerCommand } from '@/lib/commands';
import { APP_ISSUES_URL, APP_NEW_ISSUE_URL } from '@/lib/app-info';
import { openExternal } from '@/lib/links';
import { notify } from '@/lib/notifications';
import { pickAndOpenFolder, pickAndOpenVideos } from '@/features/library/lib/open-media';
import { openSettings } from '@/lib/settings-window';
import { openReleaseNotes } from '@/lib/release-notes-window';
import { checkForUpdates } from '@/lib/updater';
import { usePlaybackStore } from '@/stores/playback';
import { useLayoutStore } from '@/stores/layout';
import { useProjectStore } from '@/stores/project';
import { useUIStore } from '@/stores/ui';

/** Registers the application commands shared by the menu, palette and shortcuts. */
export function useAppCommands() {
  const setPaletteOpen = useUIStore((state) => state.setPaletteOpen);
  const setPreferencesOpen = useUIStore((state) => state.setPreferencesOpen);
  const setAboutOpen = useUIStore((state) => state.setAboutOpen);
  const setBugReportOpen = useUIStore((state) => state.setBugReportOpen);

  useEffect(() => {
    const unregister = [
      registerCommand({
        id: 'project.new',
        title: 'New project',
        group: 'File',
        shortcut: 'Mod+N',
        run: () => useProjectStore.getState().newProject(),
      }),
      registerCommand({
        id: 'movie.open',
        title: 'Open videos…',
        group: 'File',
        shortcut: 'Mod+O',
        run: pickAndOpenVideos,
      }),
      registerCommand({
        id: 'folder.open',
        title: 'Open project folder…',
        group: 'File',
        run: pickAndOpenFolder,
      }),
      registerCommand({
        id: 'export.open',
        title: 'Export reel…',
        group: 'File',
        shortcut: 'Mod+E',
        run: () => {
          const { phase, openExportDialog } = useProjectStore.getState();
          if (phase === 'ready' || phase === 'exported') {
            openExportDialog();
          } else {
            void notify({
              title: 'Nothing to export yet',
              body: 'Open a movie and finish the workflow first.',
              native: false,
            });
          }
        },
      }),
      registerCommand({
        id: 'edit.undo',
        title: 'Undo',
        group: 'Edit',
        shortcut: 'Mod+Z',
        run: () => {
          document.execCommand('undo');
        },
      }),
      registerCommand({
        id: 'edit.redo',
        title: 'Redo',
        group: 'Edit',
        shortcut: 'Mod+Shift+Z',
        run: () => {
          document.execCommand('redo');
        },
      }),
      registerCommand({
        id: 'app.command-palette',
        title: 'Open command palette',
        group: 'General',
        shortcut: 'Mod+K',
        run: () => setPaletteOpen(true),
      }),
      registerCommand({
        id: 'app.preferences',
        title: 'Preferences',
        group: 'General',
        shortcut: 'Mod+,',
        run: () => setPreferencesOpen(true),
      }),
      registerCommand({
        id: 'app.settings',
        title: 'Open settings',
        group: 'General',
        run: () => {
          void openSettings();
        },
      }),
      registerCommand({
        id: 'app.about',
        title: 'About CutCube',
        group: 'General',
        run: () => setAboutOpen(true),
      }),
      registerCommand({
        id: 'app.whats-new',
        title: 'Release notes',
        group: 'General',
        run: () => {
          void openReleaseNotes();
        },
      }),
      registerCommand({
        id: 'app.send-feedback',
        title: 'Send feedback',
        group: 'General',
        run: () => {
          void openExternal(`${APP_NEW_ISSUE_URL}?title=${encodeURIComponent('Feedback')}`);
        },
      }),
      registerCommand({
        id: 'app.report-bug',
        title: 'Report a bug',
        group: 'General',
        run: () => setBugReportOpen(true),
      }),
      registerCommand({
        id: 'app.contact-support',
        title: 'Contact support',
        group: 'General',
        run: () => {
          void openExternal(APP_ISSUES_URL);
        },
      }),
      registerCommand({
        id: 'playback.toggle',
        title: 'Play / pause preview',
        group: 'View',
        shortcut: 'Space',
        run: () => usePlaybackStore.getState().toggle(),
      }),
      registerCommand({
        id: 'view.narration',
        title: 'Go to Narration',
        group: 'View',
        shortcut: 'Mod+Alt+3',
        run: () => useLayoutStore.getState().setCenterMode('narration'),
      }),
      registerCommand({
        id: 'view.mix',
        title: 'Go to Mix',
        group: 'View',
        shortcut: 'Mod+Alt+4',
        run: () => useLayoutStore.getState().setCenterMode('mix'),
      }),
      registerCommand({
        id: 'view.format',
        title: 'Go to Format',
        group: 'View',
        shortcut: 'Mod+Alt+5',
        run: () => useLayoutStore.getState().setCenterMode('format'),
      }),
      registerCommand({
        id: 'app.check-updates',
        title: 'Check for updates',
        group: 'General',
        run: () => {
          void checkForUpdates();
        },
      }),
      registerCommand({
        id: 'app.test-notification',
        title: 'Send test notification',
        group: 'General',
        run: () => notify({ title: 'CutCube', body: 'Notifications are working.' }),
      }),
    ];

    return () => unregister.forEach((fn) => fn());
  }, [setAboutOpen, setBugReportOpen, setPaletteOpen, setPreferencesOpen]);
}
