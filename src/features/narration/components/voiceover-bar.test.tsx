// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('@/lib/notifications', () => ({ notify }));

import { VoiceoverBar } from './voiceover-bar';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  notify.mockReset();
});

describe('VoiceoverBar recording failures', () => {
  it('shows an actionable message when microphone permission is denied', async () => {
    const getUserMedia = vi.fn(async () => {
      throw new DOMException('Permission denied', 'NotAllowedError');
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    render(<VoiceoverBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));

    expect(notify).toHaveBeenCalledWith({
      title: 'Microphone unavailable',
      body: 'Allow microphone access in system settings, then try recording again.',
      native: false,
    });
  });

  it('stops acquired microphone tracks if recorder startup throws', async () => {
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    const getUserMedia = vi.fn(async () => stream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    vi.stubGlobal(
      'MediaRecorder',
      class {
        constructor(_stream: MediaStream) {
          throw new Error('Unsupported recording format');
        }
      },
    );

    render(<VoiceoverBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith({
      title: 'Microphone unavailable',
      body: 'Recording could not start. Check your microphone and try again.',
      native: false,
    });
  });
});
