// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => `asset://localhost/${path}`,
  invoke,
  isTauri: () => true,
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import { createMediaAsset } from '@/features/library/model/media-asset';
import { useLayoutStore } from '@/stores/layout';
import { type Scene, useProjectStore } from '@/stores/project';
import { TimelineArea } from './timeline-area';

const scene: Scene = {
  id: 'scene-1',
  assetId: 'asset-1',
  title: 'Opening',
  start: 0,
  end: 10,
  trimStart: 0,
  trimEnd: 10,
  selected: true,
  script: '',
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('TimelineArea thumbnails', () => {
  it('loads and displays a real cached frame for a source clip', async () => {
    invoke.mockResolvedValue([{ id: 'scene-1', path: '/cache/frame.jpg' }]);
    const asset = createMediaAsset({
      path: '/media/movie.mp4',
      durationSeconds: 10,
      status: 'ready',
    });
    useProjectStore.setState({
      assets: [asset],
      activeAssetId: asset.id,
      scenes: [{ ...scene, assetId: asset.id }],
      activeSceneId: scene.id,
      thumbnails: {},
      waveform: [],
      waveformLoading: false,
      projectRoot: null,
    });
    useLayoutStore.setState({ timelineMode: 'source', centerMode: 'trim', zoom: 1 });

    render(
      <TooltipProvider>
        <TimelineArea />
      </TooltipProvider>,
    );

    const image = await screen.findByRole('img', { name: 'Frame from Opening' });
    expect(image.getAttribute('src')).toBe('asset://localhost//cache/frame.jpg');
    expect(invoke).toHaveBeenCalledWith(
      'generate_thumbnails',
      expect.objectContaining({ path: asset.path, requests: [{ id: 'scene-1', time: 5 }] }),
    );
  });
});
