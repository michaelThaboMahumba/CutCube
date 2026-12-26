import { baseName, clamp } from '@/lib/format';
import type { ExportFormat, ProjectState, Scene, WorkflowStep } from './types';

export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const STEP_STATUS: Record<WorkflowStep, string> = {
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

interface SceneCut {
  start: number;
  end: number;
}

export interface MovieInfo {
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

export interface ScannedVideo {
  path: string;
  name: string;
  sizeBytes: number;
}

export function sceneTitle(index: number, count: number) {
  if (index === 0) return 'Opening';
  if (index === count - 1) return 'Closing shot';
  return SCENE_TITLES[index % SCENE_TITLES.length];
}

export function sceneFromCut(cut: SceneCut, index: number, count: number, assetId: string): Scene {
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

export function buildFallbackScenes(duration: number, assetId: string): Scene[] {
  const count = clamp(Math.round(duration / 300), 5, 12);
  return Array.from({ length: count }, (_, index) => {
    const start = (duration / count) * index;
    const end = (duration / count) * (index + 1);
    return sceneFromCut({ start, end }, index, count, assetId);
  });
}

export function patchAsset<T extends { id: string }>(
  assets: T[],
  id: string,
  patch: Partial<T>,
): T[] {
  return assets.map((asset) => (asset.id === id ? { ...asset, ...patch } : asset));
}

export function activeAsset(state: ProjectState) {
  return state.assets.find((asset) => asset.id === state.activeAssetId) ?? null;
}

export function resetProjectData() {
  return {
    view: 'editor' as const,
    phase: 'empty' as const,
    activeStep: 'scenes' as const,
    completed: {},
    assets: [],
    activeAssetId: null,
    projectRoot: null,
    projectExportsDir: null,
    scenes: [],
    activeSceneId: null,
    thumbnails: {},
    thumbnailsLoading: false,
    format: 'vertical' as ExportFormat,
    exportFormat: 'vertical' as ExportFormat,
    mix: { narration: 80, movie: 35, music: 20, ducking: true },
    voiceover: { recorded: false, path: null, generated: false, durationSeconds: 0 },
    exportProgress: 0,
    exportPath: null,
    exportVideoPath: null,
    exportWarning: null,
    exportRun: 0,
    saveState: 'saved' as const,
    saveError: null,
    lastSavedAt: null,
    error: null,
    status: 'Ready. No videos loaded.',
    exportDialogOpen: false,
  };
}

export function getBaseName(path: string) {
  return baseName(path);
}
