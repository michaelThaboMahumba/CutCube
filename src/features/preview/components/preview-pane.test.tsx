// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { usePlaybackStore } from '@/stores/playback';
import { type Scene, useProjectStore } from '@/stores/project';
import { PreviewPane } from './preview-pane';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  usePlaybackStore.getState().reset();
});

describe('PreviewPane media playback', () => {
  it('loads the generated proxy and changes the rendered crop with format', async () => {
    invoke.mockResolvedValue('/project/.cutcube/renders/preview.mp4');
    const asset = createMediaAsset({
      path: '/media/movie.mp4',
      durationSeconds: 10,
      status: 'ready',
    });
    useProjectStore.setState({
      assets: [asset],
      activeAssetId: asset.id,
      scenes: [],
      projectRoot: '/project',
      format: 'vertical',
    });
    useLayoutStore.setState({ timelineMode: 'source' });
    usePlaybackStore.setState({ duration: 10 });
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <TooltipProvider>
        <PreviewPane />
      </TooltipProvider>,
    );

    const video = await screen.findByLabelText('Video preview');
    await waitFor(() => {
      expect(video.getAttribute('src')).toBe(
        'asset://localhost//project/.cutcube/renders/preview.mp4',
      );
    });
    expect(video.parentElement?.dataset.format).toBe('vertical');
    expect(invoke).toHaveBeenCalledWith('create_preview_proxy', {
      path: asset.path,
      root: '/project',
    });
    fireEvent.loadedMetadata(video);
    await userEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(play).toHaveBeenCalledOnce());

    await userEvent.click(screen.getByRole('button', { name: '9:16' }));
    expect(video.parentElement?.dataset.format).toBe('horizontal');
  });

  it('skips removed source ranges while playing the reel', async () => {
    invoke.mockResolvedValue('/project/.cutcube/renders/preview.mp4');
    const asset = createMediaAsset({
      path: '/media/movie.mp4',
      durationSeconds: 10,
      status: 'ready',
    });
    const scenes: Scene[] = [
      {
        id: 'scene-1',
        assetId: asset.id,
        title: 'First',
        start: 0,
        end: 5,
        trimStart: 0,
        trimEnd: 5,
        selected: true,
        script: '',
      },
      {
        id: 'scene-2',
        assetId: asset.id,
        title: 'Second',
        start: 6,
        end: 10,
        trimStart: 7,
        trimEnd: 10,
        selected: true,
        script: '',
      },
    ];
    useProjectStore.setState({
      assets: [asset],
      activeAssetId: asset.id,
      scenes,
      projectRoot: '/project',
    });
    useLayoutStore.setState({ timelineMode: 'reel' });
    usePlaybackStore.setState({ duration: 8, playing: true });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    render(
      <TooltipProvider>
        <PreviewPane />
      </TooltipProvider>,
    );
    const video = (await screen.findByLabelText('Video preview')) as HTMLVideoElement;
    fireEvent.loadedMetadata(video);
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 6 });
    fireEvent.timeUpdate(video);

    expect(video.currentTime).toBe(7);
    expect(usePlaybackStore.getState().time).toBe(5);
    usePlaybackStore.getState().tick(1);
    expect(usePlaybackStore.getState().time).toBe(5);
  });

  it('shows a safe preview error without the internal source path', async () => {
    invoke.mockRejectedValue(new Error('failed to read /private/movies/secret.mp4'));
    const asset = createMediaAsset({
      path: '/private/movies/secret.mp4',
      durationSeconds: 10,
      status: 'ready',
    });
    useProjectStore.setState({
      assets: [asset],
      activeAssetId: asset.id,
      scenes: [],
      projectRoot: null,
    });

    render(
      <TooltipProvider>
        <PreviewPane />
      </TooltipProvider>,
    );

    expect(await screen.findByText('Preview unavailable. Try reopening the video.')).toBeTruthy();
    expect(document.body.textContent).not.toContain('/private/movies/secret.mp4');
  });
});
