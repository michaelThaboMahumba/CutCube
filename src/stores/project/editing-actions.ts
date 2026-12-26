import { invoke, isTauri } from '@tauri-apps/api/core';
import { scenesForAsset } from '@/features/library/model/scene-filter';
import { errorLogContext } from '@/lib/errors';
import { clamp } from '@/lib/format';
import { logger } from '@/lib/logger';
import { activeAsset } from './helpers';
import type { ProjectSlice, Scene } from './types';

export const createEditingActions: ProjectSlice<
  | 'selectScene'
  | 'toggleScene'
  | 'setSceneTrim'
  | 'splitActiveScene'
  | 'saveTrim'
  | 'setSceneScript'
  | 'saveScript'
  | 'loadThumbnails'
  | 'loadWaveform'
  | 'setFormat'
  | 'setMix'
  | 'saveMix'
  | 'setVoiceover'
  | 'completeStep'
> = (set, get) => ({
  selectScene: (id) => set({ activeSceneId: id }),

  toggleScene: (id) =>
    set((state) => ({
      scenes: state.scenes.map((scene) =>
        scene.id === id ? { ...scene, selected: !scene.selected } : scene,
      ),
    })),

  setSceneTrim: (id, trimStart, trimEnd) =>
    set((state) => ({
      scenes: state.scenes.map((scene) => {
        if (scene.id !== id) return scene;
        const minimumLength = Math.min(0.5, Math.max(0, scene.end - scene.start));
        const nextStart = clamp(trimStart, scene.start, scene.end - minimumLength);
        const nextEnd = clamp(trimEnd, nextStart + minimumLength, scene.end);
        return { ...scene, trimStart: nextStart, trimEnd: nextEnd };
      }),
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

  saveTrim: () =>
    set((state) => ({
      completed: { ...state.completed, trim: true },
      activeStep: 'script',
      status: 'Trim saved. Next: write the narration.',
    })),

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
      .map((scene) => ({ id: scene.id, time: (scene.trimStart + scene.trimEnd) / 2 }));
    if (requests.length === 0) return;

    const batchSize = 12;
    set({ thumbnailsLoading: true });
    try {
      for (let index = 0; index < requests.length; index += batchSize) {
        const result = await invoke<Array<{ id: string; path: string }>>('generate_thumbnails', {
          path: asset.path,
          requests: requests.slice(index, index + batchSize),
          root: get().projectRoot,
        });
        set((state) => ({
          thumbnails: {
            ...state.thumbnails,
            ...Object.fromEntries(result.map((thumbnail) => [thumbnail.id, thumbnail.path])),
          },
        }));
      }
    } catch (error) {
      logger.warn('Could not generate thumbnails', { cause: errorLogContext(error) });
    } finally {
      set({ thumbnailsLoading: false });
    }
  },

  loadWaveform: async () => {
    const asset = activeAsset(get());
    if (!asset || !isTauri() || get().waveformLoading) return;
    if (get().waveform.length > 0) return;

    set({ waveformLoading: true });
    try {
      const result = await invoke<{ peaks: number[]; sampleCount: number }>('generate_waveform', {
        path: asset.path,
      });
      set({ waveform: result.peaks });
    } catch (error) {
      logger.warn('Could not generate waveform', { cause: errorLogContext(error) });
    } finally {
      set({ waveformLoading: false });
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
  completeStep: (step) => set((state) => ({ completed: { ...state.completed, [step]: true } })),
});
