import { create } from 'zustand';

interface PlaybackState {
  time: number;
  playing: boolean;
  duration: number;
  setDuration: (duration: number) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (time: number) => void;
  tick: (deltaSeconds: number) => void;
  reset: () => void;
}

export const usePlaybackStore = create<PlaybackState>((set) => ({
  time: 0,
  playing: false,
  duration: 0,
  setDuration: (duration) =>
    set((state) => ({
      duration,
      time: Math.min(state.time, duration),
    })),
  play: () => set({ playing: true }),
  pause: () => set({ playing: false }),
  toggle: () =>
    set((state) => ({
      playing: !state.playing,
    })),
  seek: (time) =>
    set((state) => ({
      time: Math.min(Math.max(0, time), state.duration || time),
    })),
  tick: (deltaSeconds) =>
    set((state) => {
      const next = state.time + deltaSeconds;
      if (state.duration > 0 && next >= state.duration) {
        return { time: state.duration, playing: false };
      }
      return { time: next };
    }),
  reset: () => set({ time: 0, playing: false, duration: 0 }),
}));
