// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMediaAsset } from '@/features/library/model/media-asset';
import { usePreferencesStore } from '@/stores/preferences';
import { type Scene, useProjectStore } from '@/stores/project';
import { ExportDialog } from './export-dialog';

const originalStartExport = useProjectStore.getState().startExport;

function selectedScene(): Scene {
  return {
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
}

afterEach(() => {
  cleanup();
  useProjectStore.setState({
    exportDialogOpen: false,
    startExport: originalStartExport,
  });
});

describe('ExportDialog', () => {
  it('exports with the project format instead of overriding it with the preference', async () => {
    const startExport = vi.fn(async () => {});
    useProjectStore.setState({
      exportDialogOpen: true,
      format: 'horizontal',
      assets: [createMediaAsset({ path: '/media/movie.mp4', status: 'ready' })],
      activeAssetId: 'asset-1',
      scenes: [selectedScene()],
      startExport,
    });
    usePreferencesStore.setState((state) => ({
      preferences: { ...state.preferences, exportFormat: 'vertical' },
    }));

    render(<ExportDialog />);
    expect(
      screen.getByRole('button', { name: /Horizontal 16:9/ }).getAttribute('aria-pressed'),
    ).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));

    expect(startExport).toHaveBeenCalledWith('horizontal');
  });
});
