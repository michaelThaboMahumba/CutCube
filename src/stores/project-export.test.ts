// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const { invoke, open, notify } = vi.hoisted(() => ({
  invoke: vi.fn(),
  open: vi.fn(),
  notify: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => true }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open }));
vi.mock('@/lib/notifications', () => ({ notify }));
vi.mock('@tauri-apps/plugin-log', () => ({
  debug: vi.fn(async () => {}),
  error: vi.fn(async () => {}),
  info: vi.fn(async () => {}),
  warn: vi.fn(async () => {}),
}));

import { createMediaAsset } from '@/features/library/model/media-asset';
import { useProjectStore, type Scene } from './project';

const scene: Scene = {
  id: 'scene-1',
  assetId: 'asset-1',
  title: 'Scene',
  start: 0,
  end: 10,
  trimStart: 0,
  trimEnd: 10,
  selected: true,
  script: '',
};

afterEach(() => {
  vi.clearAllMocks();
  useProjectStore.setState({
    phase: 'ready',
    assets: [],
    activeAssetId: null,
    scenes: [],
    exportProgress: 0,
    exportRun: 0,
    error: null,
  });
});

describe('project export errors', () => {
  it('keeps internal export errors out of user-visible state', async () => {
    open.mockResolvedValue('/tmp/cutcube-exports');
    invoke.mockRejectedValue(new Error('private path /secret/movie.mp4 failed'));
    useProjectStore.setState({
      phase: 'ready',
      assets: [createMediaAsset({ path: '/media/movie.mp4', status: 'ready' })],
      activeAssetId: 'asset-1',
      scenes: [scene],
      exportProgress: 0,
      exportRun: 0,
      error: null,
    });

    await useProjectStore.getState().startExport('horizontal');

    const state = useProjectStore.getState();
    expect(state.phase).toBe('error');
    expect(state.error).toBe(
      'The reel could not be exported. Check the save location and available storage, then try again.',
    );
    expect(state.error).not.toContain('/secret/movie.mp4');
    expect(notify).toHaveBeenCalledWith({
      title: 'Export failed',
      body: state.error,
      native: false,
    });
  });
});
