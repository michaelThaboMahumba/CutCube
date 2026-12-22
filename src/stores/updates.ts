import { create } from 'zustand';

interface UpdateState {
  readyVersion: string | null;
  setReadyVersion: (version: string | null) => void;
}

export const useUpdateStore = create<UpdateState>((set) => ({
  readyVersion: null,
  setReadyVersion: (readyVersion) => set({ readyVersion }),
}));
