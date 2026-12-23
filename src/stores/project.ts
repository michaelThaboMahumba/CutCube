import { create } from 'zustand';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';
import { baseName, clamp } from '@/lib/format';
import { usePreferencesStore } from '@/stores/preferences';
import { usePlaybackStore } from '@/stores/playback';

export type WorkflowStep = 'scenes' | 'trim' | 'script' | 'voiceover' | 'mix' | 'format';
export type AppView = 'launch' | 'editor' | 'settings';
export type EditorPhase =
  | 'empty'
  | 'loading'
  | 'analyzing'
  | 'ready'
  | 'error'
  | 'cancelled'
  | 'exporting'
  | 'exported';
export type ExportFormat = 'vertical' | 'horizontal';

export interface Scene {
  id: string;
  title: string;
  start: number;
  end: number;
  trimStart: number;
  trimEnd: number;
  selected: boolean;
  script: string;
}

export interface MixSettings {
  narration: number;
  movie: number;
  music: number;
  ducking: boolean;
}

export interface VoiceoverState {
  recorded: boolean;
  path: string | null;
  generated: boolean;
  durationSeconds: number;
}

interface MovieInfo {
  name: string;
  sizeBytes: number;
  durationSeconds: number | null;
  extension: string;
  width?: number;
  height?: number;
  videoCodec?: string | null;
  audioCodec?: string | null;
  fps?: number;
}

interface SceneCut {
  start: number;
  end: number;
}

interface ExportResult {
  folder: string;
  videoPath: string | null;
  warning: string | null;
}

interface ProjectState {
  view: AppView;
  phase: EditorPhase;
  activeStep: WorkflowStep;
  completed: Partial<Record<WorkflowStep, boolean>>;

  moviePath: string | null;
  movieName: string | null;
  movieSize: number;
  duration: number;
  scenes: Scene[];
  activeSceneId: string | null;
  thumbnails: Record<string, string>;
  thumbnailsLoading: boolean;

  format: ExportFormat;
  exportFormat: ExportFormat;
  mix: MixSettings;
  voiceover: VoiceoverState;

  loadingProgress: number;
  analysisProgress: number;
  exportProgress: number;
  exportPath: string | null;
  exportVideoPath: string | null;
  exportWarning: string | null;
  exportRun: number;
  analysisRun: number;
  saveState: 'saved' | 'saving' | 'failed';
  saveError: string | null;
  lastSavedAt: number | null;
  error: string | null;
  status: string;
  exportDialogOpen: boolean;

  setView: (view: AppView) => void;
  setStep: (step: WorkflowStep) => void;
  openMovie: (path: string) => Promise<void>;
  newProject: () => void;
  goLaunch: () => void;
  goSettings: () => void;

  selectScene: (id: string) => void;
  toggleScene: (id: string) => void;
  setSceneTrim: (id: string, trimStart: number, trimEnd: number) => void;
  splitActiveScene: (sourceTime: number) => void;
  saveTrim: () => void;
  setSceneScript: (id: string, script: string) => void;
  saveScript: () => void;
  loadThumbnails: () => Promise<void>;

  setFormat: (format: ExportFormat) => void;
  setMix: (patch: Partial<MixSettings>) => void;
  saveMix: () => void;
  setVoiceover: (patch: Partial<VoiceoverState>) => void;
  completeStep: (step: WorkflowStep) => void;

  startExport: (format: ExportFormat) => Promise<void>;
  cancelExport: () => void;
  cancelAnalysis: () => Promise<void>;
  retryAnalysis: () => Promise<void>;
  setSaveState: (state: 'saved' | 'saving' | 'failed', error?: string | null) => void;
  dismissError: () => void;
  openExportDialog: () => void;
  closeExportDialog: () => void;

  resetEditor: () => void;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const STEP_STATUS: Record<WorkflowStep, string> = {
  scenes: 'Scenes: pick the moments to keep.',
  trim: 'Trim: set where each clip starts and ends.',
  script: 'Script: write the narration.',
  voiceover: 'Voiceover: record or generate the narration.',
  mix: 'Mix: balance the narration and movie audio.',
  format: 'Format: choose how the reel is cropped.',
};

const SCENE_TITLES = [  'Opening',
  'The setup',
  'Vault break-in',
  'Double cross',
  'The chase',
  'Quiet moment',
  'The reveal',
  'Finale',
  'Aftermath',
  'Closing shot',
  'Credits',
  'Bonus',
];

function sceneTitle(index: number, count: number) {
  if (index === 0) return 'Opening';
  if (index === count - 1) return 'Closing shot';
  return SCENE_TITLES[index % SCENE_TITLES.length];
}

function sceneFromCut(cut: SceneCut, index: number, count: number): Scene {
  return {
    id: `scene-${index + 1}`,
    title: sceneTitle(index, count),
    start: cut.start,
    end: cut.end,
    trimStart: cut.start,
    trimEnd: cut.end,
    selected: index < 3,
    script: '',
  };
}

function buildFallbackScenes(duration: number): Scene[] {
  const count = clamp(Math.round(duration / 300), 5, 12);
  return Array.from({ length: count }, (_, index) => {
    const start = (duration / count) * index;
    const end = (duration / count) * (index + 1);
    return sceneFromCut({ start, end }, index, count);
  });
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  view: 'launch',
  phase: 'empty',
  activeStep: 'scenes',
  completed: {},

  moviePath: null,
  movieName: null,
  movieSize: 0,
  duration: 0,
  scenes: [],
  activeSceneId: null,
  thumbnails: {},
  thumbnailsLoading: false,

  format: 'vertical',
  exportFormat: 'vertical',
  mix: { narration: 80, movie: 35, music: 20, ducking: true },
  voiceover: { recorded: false, path: null, generated: false, durationSeconds: 0 },

  loadingProgress: 0,
  analysisProgress: 0,
  exportProgress: 0,
  exportPath: null,
  exportVideoPath: null,
  exportWarning: null,
  exportRun: 0,
  analysisRun: 0,
  saveState: 'saved',
  saveError: null,
  lastSavedAt: null,
  error: null,
  status: 'Ready. No movie loaded.',
  exportDialogOpen: false,

  setView: (view) => set({ view }),

  setStep: (step) => {
    if (step !== 'scenes' && get().scenes.length === 0) {
      set({ status: 'Open a movie first.' });
      return;
    }
    set((state) => ({
      activeStep: step,
      status: STEP_STATUS[step],
      phase: state.phase === 'exported' ? 'ready' : state.phase,
    }));
  },

  openMovie: async (path) => {
    const name = baseName(path);
    const run = get().analysisRun + 1;
    usePlaybackStore.getState().reset();
    set({
      view: 'editor',
      phase: 'loading',
      activeStep: 'scenes',
      moviePath: path,
      movieName: name,
      movieSize: 0,
      duration: 0,
      scenes: [],
      activeSceneId: null,
      thumbnails: {},
      thumbnailsLoading: false,
      completed: {},
      loadingProgress: 5,
      analysisProgress: 0,
      analysisRun: run,
      exportProgress: 0,
      exportPath: null,
      exportVideoPath: null,
      exportWarning: null,
      error: null,
      status: `Reading ${name}`,
    });

    try {
      if (isTauri()) {
        const info = await invoke<MovieInfo>('movie_info', { path });
        if (get().analysisRun !== run) return;
        set({
          movieSize: info.sizeBytes,
          duration: info.durationSeconds ?? 0,
        });
      } else {
        await delay(400);
      }
    } catch (error) {
      if (get().analysisRun !== run) return;
      logger.error('Could not read movie', { error: String(error), path });
      set({
        phase: 'error',
        error: `Could not open ${name}.`,
        status: 'Could not open file',
      });
      return;
    }

    for (let progress = 10; progress <= 100; progress += 10) {
      await delay(70);
      if (get().analysisRun !== run) return;
      set({ loadingProgress: progress });
    }

    const duration = get().duration || 108 * 60;
    set({ duration, phase: 'analyzing', analysisProgress: 2, status: 'Finding scenes' });

    let scenes: Scene[] = [];

    if (isTauri()) {
      let unlisten: (() => void) | undefined;
      try {
        unlisten = await listen<number>('analysis-progress', (event) => {
          if (get().analysisRun !== run) return;
          const progress = Math.max(2, Math.min(99, Math.round(event.payload)));
          set({
            analysisProgress: progress,
            status: `Finding scenes. ${progress}%`,
          });
        });
        const cuts = await invoke<SceneCut[]>('detect_scenes', { path });
        if (get().analysisRun !== run) return;
        scenes = cuts.map((cut, index) => sceneFromCut(cut, index, cuts.length));
      } catch (error) {
        if (get().analysisRun !== run) return;
        const message = String(error);
        logger.error('Scene detection failed', { error: message, path });
        if (message.toLowerCase().includes('cancel')) {
          set({
            phase: 'cancelled',
            status: 'Scene detection cancelled.',
          });
          return;
        }
        set({
          phase: 'error',
          error: `Could not analyze ${name}. ${message}`,
          status: 'Scene detection failed',
        });
        return;
      } finally {
        unlisten?.();
      }
    } else {
      const fallback = buildFallbackScenes(duration);
      for (let index = 0; index < fallback.length; index += 1) {
        await delay(160);
        if (get().analysisRun !== run) return;
        scenes = [...scenes, fallback[index]];
        set({
          scenes: [...scenes],
          analysisProgress: Math.round(((index + 1) / fallback.length) * 100),
        });
      }
    }

    if (get().analysisRun !== run) return;

    if (scenes.length === 0) {
      scenes = [sceneFromCut({ start: 0, end: duration }, 0, 1)];
    }

    set({
      phase: 'ready',
      scenes,
      activeSceneId: scenes[0]?.id ?? null,
      analysisProgress: 100,
      status: `${scenes.length} scenes found. Pick the moments to keep.`,
    });

    void get().loadThumbnails();

    void usePreferencesStore.getState().addRecent(path);
    logger.info('Movie analyzed', { path, scenes: scenes.length, duration });
  },

  newProject: () => {
    usePlaybackStore.getState().reset();
    set({
      view: 'editor',
      phase: 'empty',
      activeStep: 'scenes',
      completed: {},
      moviePath: null,
      movieName: null,
      movieSize: 0,
      duration: 0,
      scenes: [],
      activeSceneId: null,
      error: null,
      exportPath: null,
      exportVideoPath: null,
      exportWarning: null,
      exportProgress: 0,
      status: 'New project. Open a movie to begin.',
    });
  },

  goLaunch: () => set({ view: 'launch' }),

  goSettings: () => set({ view: 'settings' }),

  selectScene: (id) => set({ activeSceneId: id }),

  toggleScene: (id) =>
    set((state) => ({
      scenes: state.scenes.map((scene) =>
        scene.id === id ? { ...scene, selected: !scene.selected } : scene,
      ),
    })),

  setSceneTrim: (id, trimStart, trimEnd) =>
    set((state) => ({
      scenes: state.scenes.map((scene) =>
        scene.id === id
          ? {
              ...scene,
              trimStart: clamp(trimStart, scene.start, scene.trimEnd - 0.5),
              trimEnd: clamp(trimEnd, scene.trimStart + 0.5, scene.end),
            }
          : scene,
      ),
    })),

  saveTrim: () =>
    set((state) => ({
      completed: { ...state.completed, trim: true },
      activeStep: 'script',
      status: 'Trim saved. Next: write the narration.',
    })),

  splitActiveScene: (sourceTime) =>
    set((state) => {
      const scene = state.scenes.find((entry) => entry.id === state.activeSceneId);
      if (!scene) return { status: 'Select a scene first.' };
      if (sourceTime <= scene.trimStart + 0.5 || sourceTime >= scene.trimEnd - 0.5) {
        return { status: 'Move the playhead inside the selected scene to split it.' };
      }

      const index = state.scenes.findIndex((entry) => entry.id === scene.id);
      const first: Scene = {
        ...scene,
        id: `${scene.id}-a`,
        title: `${scene.title} (1)`,
        end: sourceTime,
        trimEnd: sourceTime,
      };
      const second: Scene = {
        ...scene,
        id: `${scene.id}-b`,
        title: `${scene.title} (2)`,
        start: sourceTime,
        trimStart: sourceTime,
      };
      const scenes = [...state.scenes];
      scenes.splice(index, 1, first, second);

      const thumbnail = state.thumbnails[scene.id];
      return {
        scenes,
        activeSceneId: second.id,
        status: 'Scene split.',
        thumbnails: thumbnail
          ? { ...state.thumbnails, [first.id]: thumbnail, [second.id]: thumbnail }
          : state.thumbnails,
      };
    }),

  setSceneScript: (id, script) =>
    set((state) => ({
      scenes: state.scenes.map((scene) => (scene.id === id ? { ...scene, script } : scene)),
    })),

  saveScript: () =>
    set((state) => ({
      completed: { ...state.completed, script: true },
      activeStep: 'voiceover',
      status: 'Script saved. Next: voiceover.',
    })),

  loadThumbnails: async () => {
    const { moviePath, scenes, thumbnails } = get();
    if (!moviePath || !isTauri()) return;

    const requests = scenes
      .filter((scene) => !thumbnails[scene.id])
      .map((scene) => ({
        id: scene.id,
        time: (scene.trimStart + scene.trimEnd) / 2,
      }));
    if (requests.length === 0) return;

    set({ thumbnailsLoading: true });
    try {
      const result = await invoke<Array<{ id: string; dataUrl: string }>>('generate_thumbnails', {
        path: moviePath,
        requests,
      });
      set((state) => ({
        thumbnails: {
          ...state.thumbnails,
          ...Object.fromEntries(result.map((thumb) => [thumb.id, thumb.dataUrl])),
        },
        thumbnailsLoading: false,
      }));
    } catch (error) {
      logger.warn('Could not generate thumbnails', { error: String(error) });
      set({ thumbnailsLoading: false });
    }
  },

  setFormat: (format) => set({ format }),

  setMix: (patch) => set((state) => ({ mix: { ...state.mix, ...patch } })),

  saveMix: () =>
    set((state) => ({
      completed: { ...state.completed, mix: true },
      activeStep: 'format',
      status: 'Mix saved. Next: choose a format.',
    })),

  setVoiceover: (patch) => set((state) => ({ voiceover: { ...state.voiceover, ...patch } })),

  completeStep: (step) =>
    set((state) => ({ completed: { ...state.completed, [step]: true } })),

  openExportDialog: () => set({ exportDialogOpen: true }),
  closeExportDialog: () => set({ exportDialogOpen: false }),

  startExport: async (format) => {
    const selectedScenes = get().scenes.filter((scene) => scene.selected);
    if (selectedScenes.length === 0) {
      await notify({
        title: 'Nothing to export',
        body: 'Keep at least one scene first.',
        native: false,
      });
      return;
    }

    let destination: string | null = null;

    if (isTauri()) {
      const directory = await open({
        directory: true,
        multiple: false,
        title: 'Choose where to save the project',
        defaultPath: usePreferencesStore.getState().preferences.exportFolder ?? undefined,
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
    if (isTauri()) {
      unlisten = await listen<number>('export-progress', (event) => {
        if (get().exportRun !== run) return;
        set({ exportProgress: Math.max(1, Math.min(99, Math.round(event.payload))) });
      });
    }

    try {
      let folder = '/tmp/cutcube-export';
      let videoPath: string | null = null;
      let warning: string | null = null;

      if (destination) {
        const state = get();
        const result = await invoke<ExportResult>('export_reel', {
          destination,
          payload: {
            projectName: state.movieName?.replace(/\.[^.]+$/, '') ?? 'Untitled reel',
            moviePath: state.moviePath,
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
            })),
          },
        });
        folder = result.folder;
        videoPath = result.videoPath;
        warning = result.warning;
      } else {
        for (let progress = 0; progress <= 100; progress += 5) {
          await delay(80);
          if (get().exportRun !== run) return;
          set({ exportProgress: progress });
        }
      }

      if (get().exportRun !== run) return;

      set((state) => ({
        phase: 'exported',
        exportProgress: 100,
        exportPath: folder,
        exportVideoPath: videoPath,
        exportWarning: warning,
        completed: {
          ...state.completed,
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
      logger.error('Export failed', { error: String(error) });
      set({
        phase: 'error',
        error: `Export failed: ${String(error)}`,
        status: 'Export failed',
      });
    } finally {
      unlisten?.();
    }
  },

  cancelExport: () => {
    if (isTauri()) void invoke('cancel_job').catch(() => {});
    set((state) => ({
      phase: 'ready',
      exportProgress: 0,
      exportRun: state.exportRun + 1,
      status: 'Export cancelled.',
    }));
  },

  cancelAnalysis: async () => {
    if (isTauri()) {
      try {
        await invoke('cancel_job');
      } catch {
        // The job may already have finished.
      }
    }
    set((state) => ({
      analysisRun: state.analysisRun + 1,
      analysisProgress: 0,
      phase: state.scenes.length > 0 ? 'ready' : 'cancelled',
      status: 'Scene detection cancelled.',
    }));
  },

  retryAnalysis: async () => {
    const path = get().moviePath;
    if (path) await get().openMovie(path);
  },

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
    set((state) => ({
      phase: 'empty',
      activeStep: 'scenes',
      completed: {},
      moviePath: null,
      movieName: null,
      movieSize: 0,
      duration: 0,
      scenes: [],
      activeSceneId: null,
      error: null,
      exportPath: null,
      exportVideoPath: null,
      exportWarning: null,
      exportProgress: 0,
      analysisRun: state.analysisRun + 1,
      status: 'Ready. No movie loaded.',
    }));
  },
}));
