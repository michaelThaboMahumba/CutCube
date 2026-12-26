import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { errorLogContext, reportUserError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';
import { usePreferencesStore } from '@/stores/preferences';
import { activeAsset } from './helpers';
import type { ExportResult, ProjectSlice } from './types';

export const createExportActions: ProjectSlice<
  'openExportDialog' | 'closeExportDialog' | 'startExport' | 'cancelExport'
> = (set, get) => ({
  openExportDialog: () => set({ exportDialogOpen: true }),
  closeExportDialog: () => set({ exportDialogOpen: false }),

  startExport: async (format) => {
    const state = get();
    const selectedScenes = state.scenes.filter((scene) => scene.selected);
    if (selectedScenes.length === 0) {
      await notify({
        title: 'Nothing to export',
        body: 'Keep at least one scene first.',
        native: false,
      });
      return;
    }

    const asset = activeAsset(state) ?? state.assets[0];
    const pathForAsset = (assetId: string) =>
      state.assets.find((entry) => entry.id === assetId)?.path ?? asset?.path ?? '';
    let destination: string | null = null;

    if (isTauri()) {
      const directory = await open({
        directory: true,
        multiple: false,
        title: 'Choose where to save the project',
        defaultPath:
          (state.projectRoot
            ? state.projectExportsDir
            : usePreferencesStore.getState().preferences.exportFolder) ?? undefined,
      });
      if (typeof directory !== 'string') {
        set({ exportDialogOpen: false, status: 'Export cancelled.' });
        return;
      }
      destination = directory;
      void usePreferencesStore.getState().setPreference('exportFolder', directory);
    }

    const run = get().exportRun + 1;
    set({
      exportRun: run,
      exportFormat: format,
      format,
      exportDialogOpen: false,
      phase: 'exporting',
      exportProgress: 0,
      exportPath: null,
      exportVideoPath: null,
      exportWarning: null,
      activeStep: 'format',
      status: 'Exporting',
    });

    let unlisten: (() => void) | undefined;
    try {
      if (isTauri()) {
        unlisten = await listen<number>('export-progress', (event) => {
          if (get().exportRun !== run) return;
          set({ exportProgress: Math.max(1, Math.min(99, Math.round(event.payload))) });
        });
      }

      let folder = '/tmp/cutcube-export';
      let videoPath: string | null = null;
      let warning: string | null = null;

      if (destination) {
        const result = await invoke<ExportResult>('export_reel', {
          destination,
          payload: {
            projectName: asset?.name.replace(/\.[^.]+$/, '') ?? 'Untitled reel',
            moviePath: asset?.path ?? null,
            format,
            script: selectedScenes.map((scene) => scene.script).join('\n\n'),
            mix: state.mix,
            voiceoverPath: state.voiceover.path,
            scenes: selectedScenes.map((scene) => ({
              id: scene.id,
              title: scene.title,
              start: scene.trimStart,
              end: scene.trimEnd,
              script: scene.script,
              sourcePath: pathForAsset(scene.assetId),
            })),
          },
        });
        folder = result.folder;
        videoPath = result.videoPath;
        warning = result.warning;
      } else {
        for (let progress = 0; progress <= 100; progress += 5) {
          await new Promise((resolve) => window.setTimeout(resolve, 80));
          if (get().exportRun !== run) return;
          set({ exportProgress: progress });
        }
      }

      if (get().exportRun !== run) return;
      set((current) => ({
        phase: 'exported',
        exportProgress: 100,
        exportPath: folder,
        exportVideoPath: videoPath,
        exportWarning: warning,
        completed: {
          ...current.completed,
          scenes: true,
          trim: true,
          script: true,
          voiceover: true,
          mix: true,
          format: true,
        },
        status: warning ? 'Export finished with a warning' : 'Export complete',
      }));
      void notify({
        title: 'Export complete',
        body: videoPath
          ? 'The reel and project files were saved.'
          : 'The project files were saved.',
      });
    } catch (error) {
      if (get().exportRun !== run) return;
      const failure = await reportUserError(error, {
        code: 'EXPORT_FAILED',
        operation: 'Reel export failed',
        title: 'Export failed',
        userMessage:
          'The reel could not be exported. Check the save location and available storage, then try again.',
      });
      set({ phase: 'error', error: failure.userMessage, status: 'Export failed' });
    } finally {
      unlisten?.();
    }
  },

  cancelExport: () => {
    if (isTauri()) {
      void invoke('cancel_job').catch((error: unknown) => {
        logger.debug('Export cancellation request did not complete', {
          cause: errorLogContext(error),
        });
      });
    }
    set((state) => ({
      phase: 'ready',
      exportProgress: 0,
      exportRun: state.exportRun + 1,
      status: 'Export cancelled.',
    }));
  },
});
