import { useEffect } from 'react';
import { usePlaybackStore } from '@/stores/playback';

/** Advances the playhead while playback is running. */
export function usePlaybackTicker() {
  const playing = usePlaybackStore((state) => state.playing);
  const mediaDriven = usePlaybackStore((state) => state.mediaDriven);

  useEffect(() => {
    if (!playing || mediaDriven) return;

    let frame = 0;
    let last = performance.now();

    const loop = (now: number) => {
      usePlaybackStore.getState().tick((now - last) / 1000);
      last = now;
      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing, mediaDriven]);
}
