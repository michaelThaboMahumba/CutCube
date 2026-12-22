import { create } from 'zustand';

interface UIState {
  paletteOpen: boolean;
  preferencesOpen: boolean;
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  setPreferencesOpen: (open: boolean) => void;
  toggleLeftSidebar: () => void;
  toggleRightSidebar: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  paletteOpen: false,
  preferencesOpen: false,
  leftSidebarOpen: true,
  rightSidebarOpen: true,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setPreferencesOpen: (preferencesOpen) => set({ preferencesOpen }),
  toggleLeftSidebar: () => set((state) => ({ leftSidebarOpen: !state.leftSidebarOpen })),
  toggleRightSidebar: () => set((state) => ({ rightSidebarOpen: !state.rightSidebarOpen })),
}));
