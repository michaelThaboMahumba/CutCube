import { create } from 'zustand';

interface UIState {
  paletteOpen: boolean;
  preferencesOpen: boolean;
  aboutOpen: boolean;
  bugReportOpen: boolean;
  authOpen: boolean;
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  setPreferencesOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;
  setBugReportOpen: (open: boolean) => void;
  setAuthOpen: (open: boolean) => void;
  toggleLeftSidebar: () => void;
  toggleRightSidebar: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  paletteOpen: false,
  preferencesOpen: false,
  aboutOpen: false,
  bugReportOpen: false,
  authOpen: false,
  leftSidebarOpen: true,
  rightSidebarOpen: true,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setPreferencesOpen: (preferencesOpen) => set({ preferencesOpen }),
  setAboutOpen: (aboutOpen) => set({ aboutOpen }),
  setBugReportOpen: (bugReportOpen) => set({ bugReportOpen }),
  setAuthOpen: (authOpen) => set({ authOpen }),
  toggleLeftSidebar: () => set((state) => ({ leftSidebarOpen: !state.leftSidebarOpen })),
  toggleRightSidebar: () => set((state) => ({ rightSidebarOpen: !state.rightSidebarOpen })),
}));
