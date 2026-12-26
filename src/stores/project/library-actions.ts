import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  createMediaAsset,
  isVideoPath,
  type MediaAsset,
} from '@/features/library/model/media-asset';
import { scenesForAsset } from '@/features/library/model/scene-filter';
import { reportUserError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { usePlaybackStore } from '@/stores/playback';
import { usePreferencesStore } from '@/stores/preferences';
import type { MovieInfo, ScannedVideo } from './helpers';
import { enqueueAnalysis } from './runtime';
import type { ProjectSlice } from './types';

export const createLibraryActions: ProjectSlice<'openMovie' | 'openVideos' | 'selectAsset'> = (
  set,
  get,
) => ({
  openMovie: async (path) => get().openVideos([path]),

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
        await reportUserError(error, {
          code: 'SCENE_ANALYSIS_FAILED',
          operation: 'Could not scan media folder',
          title: 'Could not read this folder',
          userMessage: 'Check folder access and try again.',
          context: { path },
        });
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
        status: fresh.length === 1 ? `Added ${fresh[0].name}` : `Added ${fresh.length} videos`,
      };
    });

    if (get().scenes.length === 0) usePlaybackStore.getState().reset();

    if (isTauri()) {
      for (const asset of fresh) {
        void invoke<MovieInfo>('movie_info', { path: asset.path })
          .then((info) =>
            set((state) => ({
              assets: state.assets.map((entry) =>
                entry.id === asset.id
                  ? {
                      ...entry,
                      name: info.name,
                      sizeBytes: info.sizeBytes,
                      durationSeconds: info.durationSeconds ?? 0,
                    }
                  : entry,
              ),
            })),
          )
          .catch((error: unknown) => {
            logger.warn('Could not read video details', {
              assetId: asset.id,
              error,
            });
          });
      }
    }

    if (fresh[0]) void usePreferencesStore.getState().addRecent(fresh[0].path);
    for (const asset of fresh) enqueueAnalysis(asset.id, get);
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
});
