import { baseName } from '@/lib/format';
import { rememberProjectRoot } from '@/lib/project-root';
import { usePlaybackStore } from '@/stores/playback';
import { resetProjectData, STEP_STATUS } from './helpers';
import type { ProjectSlice } from './types';

export const createCoreActions: ProjectSlice<
  | 'setView'
  | 'setStep'
  | 'setProject'
  | 'newProject'
  | 'goLaunch'
  | 'goSettings'
  | 'setSaveState'
  | 'dismissError'
  | 'resetEditor'
> = (set, get) => ({
  setView: (view) => set({ view }),

  setStep: (step) => {
    if (step !== 'scenes' && get().scenes.length === 0) {
      set({ status: 'Open a video first.' });
      return;
    }
    set((state) => ({
      activeStep: step,
      status: STEP_STATUS[step],
      phase: state.phase === 'exported' ? 'ready' : state.phase,
    }));
  },

  setProject: (root, exportsDir) => {
    get().newProject();
    set({
      projectRoot: root,
      projectExportsDir: exportsDir,
      status: `Opened ${baseName(root)}.`,
    });
    rememberProjectRoot(root);
  },

  newProject: () => {
    usePlaybackStore.getState().reset();
    rememberProjectRoot(null);
    set({ ...resetProjectData(), status: 'New project. Open a video to begin.' });
  },

  goLaunch: () => set({ view: 'launch' }),
  goSettings: () => set({ view: 'settings' }),

  setSaveState: (saveState, saveError = null) =>
    set({
      saveState,
      saveError,
      lastSavedAt: saveState === 'saved' ? Date.now() : get().lastSavedAt,
    }),

  dismissError: () =>
    set((state) => ({
      phase: state.scenes.length > 0 ? 'ready' : 'empty',
      error: null,
      status: 'Ready.',
    })),

  resetEditor: () => {
    usePlaybackStore.getState().reset();
    rememberProjectRoot(null);
    set(resetProjectData());
  },
});
