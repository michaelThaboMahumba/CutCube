import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const LEFT_MIN = 220;
export const LEFT_MAX = 420;
export const RIGHT_MIN = 260;
export const RIGHT_MAX = 480;

type LibraryTab = 'videos' | 'scenes';
export type TimelineMode = 'source' | 'reel';
type CenterMode = 'preview' | 'scenes' | 'trim' | 'narration' | 'mix' | 'format';

interface LayoutState {
  leftWidth: number;
  rightWidth: number;
  snapping: boolean;
  zoom: number;
  libraryTab: LibraryTab;
  timelineMode: TimelineMode;
  centerMode: CenterMode;
  setLeftWidth: (width: number) => void;
  setRightWidth: (width: number) => void;
  toggleSnapping: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setLibraryTab: (tab: LibraryTab) => void;
  setTimelineMode: (mode: TimelineMode) => void;
  setCenterMode: (mode: CenterMode) => void;
}

export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      leftWidth: 272,
      rightWidth: 304,
      snapping: true,
      zoom: 1,
      libraryTab: 'videos',
      timelineMode: 'reel',
      centerMode: 'preview',
      setLeftWidth: (leftWidth) => set({ leftWidth }),
      setRightWidth: (rightWidth) => set({ rightWidth }),
      toggleSnapping: () => set((state) => ({ snapping: !state.snapping })),
      zoomIn: () => set((state) => ({ zoom: Math.min(4, state.zoom + 1) })),
      zoomOut: () => set((state) => ({ zoom: Math.max(1, state.zoom - 1) })),
      setLibraryTab: (libraryTab) => set({ libraryTab }),
      setTimelineMode: (timelineMode) => set({ timelineMode }),
      setCenterMode: (centerMode) => set({ centerMode }),
    }),
    { name: 'cutcube.layout' },
  ),
);
