import { useEffect } from 'react';
import { registerCommand } from '@/lib/commands';
import { notify } from '@/lib/notifications';
import { pickAndOpenMovie } from '@/lib/open-movie';
import { openSettings } from '@/lib/settings-window';
import { checkForUpdates } from '@/lib/updater';
import { usePlaybackStore } from '@/stores/playback';
import { useProjectStore } from '@/stores/project';
import { useUIStore } from '@/stores/ui';

/** Registers the application commands shared by the menu, palette and shortcuts. */
export function useAppCommands() {
  const setPaletteOpen = useUIStore((state) => state.setPaletteOpen);
  const setPreferencesOpen = useUIStore((state) => state.setPreferencesOpen);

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
        title: 'Open movie…',
        group: 'File',
        shortcut: 'Mod+O',
        run: pickAndOpenMovie,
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
        run: () => {
          void openSettings();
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
  }, [setPaletteOpen, setPreferencesOpen]);
}
