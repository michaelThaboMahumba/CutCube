import { create } from 'zustand';

interface PlaybackState {
  time: number;
  playing: boolean;
  duration: number;
  mediaDriven: boolean;
  setDuration: (duration: number) => void;
  setMediaDriven: (mediaDriven: boolean) => void;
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
  mediaDriven: false,
  setDuration: (duration) =>
    set((state) => ({
      duration,
      time: Math.min(state.time, duration),
    })),
  setMediaDriven: (mediaDriven) => set({ mediaDriven }),
  play: () => set((state) => (state.duration > 0 ? { playing: true } : {})),
  pause: () => set({ playing: false }),
  toggle: () => set((state) => (state.duration > 0 ? { playing: !state.playing } : {})),
  seek: (time) =>
    set((state) => ({
      time: Math.min(Math.max(0, time), state.duration || time),
    })),
  tick: (deltaSeconds) =>
    set((state) => {
      if (state.duration <= 0 || state.mediaDriven) return {};
      const next = state.time + deltaSeconds;
      if (next >= state.duration) {
        return { time: state.duration, playing: false };
      }
      return { time: next };
    }),
  reset: () => set({ time: 0, playing: false, duration: 0, mediaDriven: false }),
}));
