import { create } from 'zustand';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notifications';
import { baseName, clamp } from '@/lib/format';
import {
  createMediaAsset,
  isAssetBusy,
  isVideoPath,
  type MediaAsset,
} from '@/features/library/model/media-asset';
import { scenesForAsset } from '@/features/library/model/scene-filter';
import { rememberProjectRoot } from '@/lib/project-root';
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
  assetId: string;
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

interface ScannedVideo {
  path: string;
  name: string;
  sizeBytes: number;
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

  assets: MediaAsset[];
  activeAssetId: string | null;
  /** Folder that owns this project, with its hidden workspace inside. */
  projectRoot: string | null;
  projectExportsDir: string | null;
  scenes: Scene[];
  activeSceneId: string | null;
  thumbnails: Record<string, string>;
  thumbnailsLoading: boolean;

  format: ExportFormat;
  exportFormat: ExportFormat;
  mix: MixSettings;
  voiceover: VoiceoverState;

  exportProgress: number;
  exportPath: string | null;
  exportVideoPath: string | null;
  exportWarning: string | null;
  exportRun: number;
  saveState: 'saved' | 'saving' | 'failed';
  saveError: string | null;
  lastSavedAt: number | null;
  error: string | null;
  status: string;
  exportDialogOpen: boolean;

  setView: (view: AppView) => void;
  setStep: (step: WorkflowStep) => void;
  openMovie: (path: string) => Promise<void>;
  openVideos: (paths: string[]) => Promise<void>;
  setProject: (root: string, exportsDir: string) => void;
  analyzeAsset: (id: string) => Promise<void>;
  verifyAssets: () => Promise<void>;
  selectAsset: (id: string) => void;
  retryAsset: (id: string) => Promise<void>;
  resumeAnalysis: () => void;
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
  loadThumbnails: (sceneIds?: string[]) => Promise<void>;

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

const SCENE_TITLES = [
  'Opening',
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

function sceneFromCut(cut: SceneCut, index: number, count: number, assetId: string): Scene {
  return {
    id: `${assetId}-s${index + 1}`,
    assetId,
    title: sceneTitle(index, count),
    start: cut.start,
    end: cut.end,
    trimStart: cut.start,
    trimEnd: cut.end,
    selected: index < 3,
    script: '',
  };
}

function buildFallbackScenes(duration: number, assetId: string): Scene[] {
  const count = clamp(Math.round(duration / 300), 5, 12);
  return Array.from({ length: count }, (_, index) => {
    const start = (duration / count) * index;
    const end = (duration / count) * (index + 1);
    return sceneFromCut({ start, end }, index, count, assetId);
  });
}

function patchAsset(assets: MediaAsset[], id: string, patch: Partial<MediaAsset>): MediaAsset[] {
  return assets.map((asset) => (asset.id === id ? { ...asset, ...patch } : asset));
}

// Analysis runs one video at a time: the scene detector reports progress
// globally, so only the running video may consume those events.
let analysisQueue: Promise<void> = Promise.resolve();
let runningAssetId: string | null = null;
const assetRuns = new Map<string, number>();

function bumpAssetRun(id: string): number {
  const run = (assetRuns.get(id) ?? 0) + 1;
  assetRuns.set(id, run);
  return run;
}

function currentAssetRun(id: string): number {
  return assetRuns.get(id) ?? 0;
}

function enqueueAnalysis(id: string) {
  analysisQueue = analysisQueue.then(
    () => useProjectStore.getState().analyzeAsset(id),
    () => useProjectStore.getState().analyzeAsset(id),
  );
}

/** The asset shown in the preview and used as the default export source. */
export function activeAsset(state: ProjectState): MediaAsset | null {
  return state.assets.find((asset) => asset.id === state.activeAssetId) ?? null;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  view: 'launch',
  phase: 'empty',
  activeStep: 'scenes',
  completed: {},

  assets: [],
  activeAssetId: null,
  projectRoot: null,
  projectExportsDir: null,
  scenes: [],
  activeSceneId: null,
  thumbnails: {},
  thumbnailsLoading: false,

  format: 'vertical',
  exportFormat: 'vertical',
  mix: { narration: 80, movie: 35, music: 20, ducking: true },
  voiceover: { recorded: false, path: null, generated: false, durationSeconds: 0 },

  exportProgress: 0,
  exportPath: null,
  exportVideoPath: null,
  exportWarning: null,
  exportRun: 0,
  saveState: 'saved',
  saveError: null,
  lastSavedAt: null,
  error: null,
  status: 'Ready. No videos loaded.',
  exportDialogOpen: false,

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

  openMovie: async (path) => {
    await get().openVideos([path]);
  },

  openVideos: async (paths) => {
    const expanded: string[] = [];
    for (const path of paths) {
      if (isVideoPath(path)) {
        expanded.push(path);
        continue;
      }
      if (!isTauri()) continue;
      try {
        const found = await invoke<ScannedVideo[]>('scan_videos', { folder: path });
        expanded.push(...found.map((video) => video.path));
      } catch (error) {
        logger.warn('Could not scan folder', { error: String(error), path });
      }
    }

    const known = new Set(get().assets.map((asset) => asset.path));
    const fresh: MediaAsset[] = [];
    for (const path of expanded) {
      if (known.has(path)) continue;
      known.add(path);
      fresh.push(createMediaAsset({ path }));
    }

    if (fresh.length === 0) {
      if (expanded.length > 0) set({ status: 'Those videos are already in the library.' });
      return;
    }

    set((state) => {
      const activeAssetId = state.activeAssetId ?? fresh[0].id;
      const firstScene = scenesForAsset(state.scenes, activeAssetId)[0];
      return {
        view: 'editor',
        assets: [...state.assets, ...fresh],
        activeAssetId,
        activeSceneId: state.activeSceneId ?? firstScene?.id ?? null,
        phase: 'analyzing',
        error: null,
        status:
          fresh.length === 1 ? `Added ${fresh[0].name}` : `Added ${fresh.length} videos`,
      };
    });

    if (get().scenes.length === 0) usePlaybackStore.getState().reset();

    // Read lengths up front so queued videos show a timecode, not just
    // "Waiting". Scene detection stays in the one-at-a-time queue.
    if (isTauri()) {
      for (const asset of fresh) {
        void invoke<MovieInfo>('movie_info', { path: asset.path })
          .then((info) =>
            set((state) => ({
              assets: patchAsset(state.assets, asset.id, {
                name: info.name,
                sizeBytes: info.sizeBytes,
                durationSeconds: info.durationSeconds ?? 0,
              }),
            })),
          )
          .catch(() => {});
      }
    }

    if (fresh[0]) void usePreferencesStore.getState().addRecent(fresh[0].path);
    for (const asset of fresh) {
      enqueueAnalysis(asset.id);
    }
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

  analyzeAsset: async (id) => {
    const asset = get().assets.find((entry) => entry.id === id);
    if (!asset) return;

    const run = bumpAssetRun(id);
    runningAssetId = id;
    set((state) => ({
      assets: patchAsset(state.assets, id, { status: 'reading', progress: 2, error: null }),
      phase: 'analyzing',
      status: `Reading ${asset.name}`,
    }));

    try {
      if (isTauri()) {
        const info = await invoke<MovieInfo>('movie_info', { path: asset.path });
        if (currentAssetRun(id) !== run) return;

        set((state) => ({
          assets: patchAsset(state.assets, id, {
            name: info.name,
            sizeBytes: info.sizeBytes,
            durationSeconds: info.durationSeconds ?? 0,
            width: info.width ?? 0,
            height: info.height ?? 0,
            status: 'finding',
            progress: 5,
          }),
        }));

        const unlisten = await listen<number>('analysis-progress', (event) => {
          if (runningAssetId !== id || currentAssetRun(id) !== run) return;
          const progress = Math.max(5, Math.min(99, Math.round(event.payload)));
          set((state) => ({
            assets: patchAsset(state.assets, id, { progress }),
            status: `Finding scenes in ${asset.name}. ${progress}%`,
          }));
        });

        try {
          const cuts = await invoke<SceneCut[]>('detect_scenes', { path: asset.path });
          if (currentAssetRun(id) !== run) return;

          const current = get().assets.find((entry) => entry.id === id);
          const duration = current?.durationSeconds ?? 0;
          const scenes =
            cuts.length > 0
              ? cuts.map((cut, index) => sceneFromCut(cut, index, cuts.length, id))
              : [sceneFromCut({ start: 0, end: duration }, 0, 1, id)];

          set((state) => ({
            scenes: [...state.scenes.filter((scene) => scene.assetId !== id), ...scenes],
            assets: patchAsset(state.assets, id, {
              status: 'ready',
              progress: 100,
              sceneCount: scenes.length,
            }),
            activeSceneId:
              state.activeAssetId === id ? (scenes[0]?.id ?? null) : state.activeSceneId,
            status: `${current?.name ?? asset.name}: ${scenes.length} scenes found.`,
          }));
        } finally {
          unlisten();
        }
      } else {
        const fallbackDuration = asset.durationSeconds || 108 * 60;
        const fallback = buildFallbackScenes(fallbackDuration, id);
        for (let index = 0; index < fallback.length; index += 1) {
          await delay(120);
          if (currentAssetRun(id) !== run) return;
          set((state) => ({
            assets: patchAsset(state.assets, id, {
              durationSeconds: fallbackDuration,
              progress: Math.round(((index + 1) / fallback.length) * 100),
            }),
            scenes: [
              ...state.scenes.filter((scene) => scene.assetId !== id),
              ...fallback.slice(0, index + 1),
            ],
          }));
        }
        if (currentAssetRun(id) !== run) return;
        set((state) => ({
          assets: patchAsset(state.assets, id, {
            status: 'ready',
            progress: 100,
            sceneCount: fallback.length,
          }),
          status: `${asset.name}: ${fallback.length} scenes found.`,
        }));
      }
    } catch (error) {
      if (currentAssetRun(id) !== run) return;
      const message = String(error);
      if (message.toLowerCase().includes('cancel')) {
        set((state) => ({
          assets: patchAsset(state.assets, id, { status: 'cancelled', progress: 0 }),
          status: 'Scene detection cancelled.',
        }));
      } else {
        logger.error('Scene detection failed', { error: message, path: asset.path });
        set((state) => ({
          assets: patchAsset(state.assets, id, {
            status: 'error',
            progress: 0,
            error: message,
          }),
          status: `Could not read ${asset.name}.`,
        }));
      }
    } finally {
      if (runningAssetId === id) runningAssetId = null;
      const state = get();
      if (state.phase === 'analyzing' && !state.assets.some(isAssetBusy)) {
        set({ phase: state.scenes.length > 0 ? 'ready' : 'empty' });
      }
    }
  },

  verifyAssets: async () => {
    if (!isTauri()) return;
    for (const asset of get().assets) {
      try {
        await invoke('movie_info', { path: asset.path });
      } catch {
        set((state) => ({
          assets: patchAsset(state.assets, asset.id, {
            status: 'error',
            error: 'The video file is missing.',
          }),
        }));
      }
    }
  },

  selectAsset: (id) => {
    const asset = get().assets.find((entry) => entry.id === id);
    if (!asset) return;
    const scenes = scenesForAsset(get().scenes, id);
    usePlaybackStore.getState().reset();
    set({
      activeAssetId: id,
      activeSceneId: scenes[0]?.id ?? null,
      status: `${asset.name}: ${scenes.length} ${scenes.length === 1 ? 'scene' : 'scenes'}.`,
    });
  },

  retryAsset: async (id) => {
    const asset = get().assets.find((entry) => entry.id === id);
    if (!asset) return;
    set((state) => ({
      assets: patchAsset(state.assets, id, { status: 'waiting', progress: 0, error: null }),
      status: `Trying ${asset.name} again.`,
    }));
    enqueueAnalysis(id);
  },

  resumeAnalysis: () => {
    for (const asset of get().assets) {
      if (asset.status === 'waiting') enqueueAnalysis(asset.id);
    }
  },

  newProject: () => {
    usePlaybackStore.getState().reset();
    rememberProjectRoot(null);
    set({
      view: 'editor',
      phase: 'empty',
      activeStep: 'scenes',
      completed: {},
      assets: [],
      activeAssetId: null,
      projectRoot: null,
      projectExportsDir: null,
      scenes: [],
      activeSceneId: null,
      error: null,
      exportPath: null,
      exportVideoPath: null,
      exportWarning: null,
      exportProgress: 0,
      status: 'New project. Open a video to begin.',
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

  loadThumbnails: async (sceneIds) => {
    const asset = activeAsset(get());
    const { scenes, thumbnails } = get();
    if (!asset || !isTauri()) return;

    const wanted = sceneIds ? new Set(sceneIds) : null;
    const requests = scenesForAsset(scenes, asset.id)
      .filter((scene) => !thumbnails[scene.id])
      .filter((scene) => !wanted || wanted.has(scene.id))
      .map((scene) => ({
        id: scene.id,
        time: (scene.trimStart + scene.trimEnd) / 2,
      }));
    if (requests.length === 0) return;

    // Small batches keep the UI responsive while FFmpeg works through them.
    const BATCH_SIZE = 12;
    set({ thumbnailsLoading: true });
    try {
      for (let index = 0; index < requests.length; index += BATCH_SIZE) {
        const batch = requests.slice(index, index + BATCH_SIZE);
        const result = await invoke<Array<{ id: string; path: string }>>(
          'generate_thumbnails',
          { path: asset.path, requests: batch, root: get().projectRoot },
        );
        set((state) => ({
          thumbnails: {
            ...state.thumbnails,
            ...Object.fromEntries(result.map((thumb) => [thumb.id, thumb.path])),
          },
        }));
      }
    } catch (error) {
      logger.warn('Could not generate thumbnails', { error: String(error) });
    } finally {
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

    const active = activeAsset(state) ?? state.assets[0];
    const pathForAsset = (assetId: string) =>
      state.assets.find((asset) => asset.id === assetId)?.path ?? active?.path ?? '';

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
        const result = await invoke<ExportResult>('export_reel', {
          destination,
          payload: {
            projectName: active?.name.replace(/\.[^.]+$/, '') ?? 'Untitled reel',
            moviePath: active?.path ?? null,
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
    const id = runningAssetId;
    if (!id) return;
    bumpAssetRun(id);
    if (isTauri()) {
      try {
        await invoke('cancel_job');
      } catch {
        // The job may already have finished.
      }
    }
    set((state) => ({
      assets: patchAsset(state.assets, id, { status: 'cancelled', progress: 0 }),
      status: 'Scene detection cancelled.',
    }));
  },

  retryAnalysis: async () => {
    const id = get().activeAssetId;
    if (id) await get().retryAsset(id);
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
    rememberProjectRoot(null);
    set({
      phase: 'empty',
      activeStep: 'scenes',
      completed: {},
      assets: [],
      activeAssetId: null,
      projectRoot: null,
      projectExportsDir: null,
      scenes: [],
      activeSceneId: null,
      error: null,
      exportPath: null,
      exportVideoPath: null,
      exportWarning: null,
      exportProgress: 0,
      status: 'Ready. No videos loaded.',
    });
  },
}));
