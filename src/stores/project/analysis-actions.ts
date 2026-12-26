import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isAssetBusy } from '@/features/library/model/media-asset';
import { errorLogContext, toAppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type { MovieInfo } from './helpers';
import { buildFallbackScenes, delay, patchAsset, sceneFromCut } from './helpers';
import {
  bumpAssetRun,
  currentAssetRun,
  enqueueAnalysis,
  getRunningAsset,
  setRunningAsset,
} from './runtime';
import type { ProjectSlice, Scene } from './types';

interface SceneCut {
  start: number;
  end: number;
}

export const createAnalysisActions: ProjectSlice<
  | 'analyzeAsset'
  | 'verifyAssets'
  | 'retryAsset'
  | 'resumeAnalysis'
  | 'cancelAnalysis'
  | 'retryAnalysis'
> = (set, get) => ({
  analyzeAsset: async (id) => {
    const asset = get().assets.find((entry) => entry.id === id);
    if (!asset) return;

    const run = bumpAssetRun(id);
    setRunningAsset(id);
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
          if (getRunningAsset() !== id || currentAssetRun(id) !== run) return;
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
          const scenes: Scene[] =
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
      const message = error instanceof Error ? error.message : String(error);
      if (message.toLowerCase().includes('cancel')) {
        set((state) => ({
          assets: patchAsset(state.assets, id, { status: 'cancelled', progress: 0 }),
          status: 'Scene detection cancelled.',
        }));
      } else {
        const failure = toAppError(
          error,
          'SCENE_ANALYSIS_FAILED',
          'Could not read this video. Check that the file is available, then try again.',
        );
        logger.error('Scene detection failed', {
          code: failure.code,
          cause: errorLogContext(error),
          path: asset.path,
        });
        set((state) => ({
          assets: patchAsset(state.assets, id, {
            status: 'error',
            progress: 0,
            error: failure.userMessage,
          }),
          status: `Could not read ${asset.name}.`,
        }));
      }
    } finally {
      if (getRunningAsset() === id) setRunningAsset(null);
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
      } catch (error) {
        logger.warn('Source video verification failed', {
          assetId: asset.id,
          cause: errorLogContext(error),
        });
        set((state) => ({
          assets: patchAsset(state.assets, asset.id, {
            status: 'error',
            error: 'The video file is missing or unavailable.',
          }),
        }));
      }
    }
  },

  retryAsset: async (id) => {
    const asset = get().assets.find((entry) => entry.id === id);
    if (!asset) return;
    set((state) => ({
      assets: patchAsset(state.assets, id, { status: 'waiting', progress: 0, error: null }),
      status: `Trying ${asset.name} again.`,
    }));
    enqueueAnalysis(id, get);
  },

  resumeAnalysis: () => {
    for (const asset of get().assets) {
      if (asset.status === 'waiting') enqueueAnalysis(asset.id, get);
    }
  },

  retryAnalysis: async () => {
    const id = get().activeAssetId;
    if (id) await get().retryAsset(id);
  },

  cancelAnalysis: async () => {
    const id = getRunningAsset();
    if (!id) return;
    bumpAssetRun(id);
    if (isTauri()) {
      try {
        await invoke('cancel_job');
      } catch (error) {
        logger.debug('Analysis cancellation request did not complete', {
          cause: errorLogContext(error),
        });
      }
    }
    set((state) => ({
      assets: patchAsset(state.assets, id, { status: 'cancelled', progress: 0 }),
      status: 'Scene detection cancelled.',
    }));
  },
});
