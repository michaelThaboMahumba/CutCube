import { isTauri } from '@tauri-apps/api/core';
import { load, type Store } from '@tauri-apps/plugin-store';
import { create } from 'zustand';
import { logger } from '@/lib/logger';

export type ThemePreference = 'dark' | 'light' | 'system';
export type ExportFormat = 'vertical' | 'horizontal';
export type LogLevelPreference = 'error' | 'warn' | 'info' | 'debug';
export type AiMode = 'local' | 'cloud';

export interface Preferences {
  theme: ThemePreference;
  exportFormat: ExportFormat;
  exportFolder: string | null;
  autosave: boolean;
  autosaveInterval: number;
  openLastProject: boolean;
  aiMode: AiMode;
  nativeNotifications: boolean;
  autoCheckUpdates: boolean;
  logLevel: LogLevelPreference;
  recentProjects: string[];
  projectTitles: Record<string, string>;
}

const defaults: Preferences = {
  theme: 'dark',
  exportFormat: 'vertical',
  exportFolder: null,
  autosave: true,
  autosaveInterval: 2,
  openLastProject: true,
  aiMode: 'local',
  nativeNotifications: true,
  autoCheckUpdates: true,
  logLevel: 'info',
  recentProjects: [],
  projectTitles: {},
};

export const preferenceDefaults: Preferences = defaults;

const STORAGE_KEY = 'preferences';
const STORE_FILE = 'settings.json';
const BROWSER_KEY = 'cutcube.preferences';

let store: Store | null = null;

interface PreferencesState {
  preferences: Preferences;
  loaded: boolean;
  loadError: string | null;
  load: () => Promise<void>;
  reload: () => Promise<void>;
  setPreference: <K extends keyof Preferences>(key: K, value: Preferences[K]) => Promise<void>;
  addRecent: (path: string) => Promise<void>;
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  preferences: defaults,
  loaded: false,
  loadError: null,

  load: async () => {
    if (get().loaded) return;
    try {
      if (isTauri()) {
        store = await load(STORE_FILE, { autoSave: true });
        const saved = await store.get<Partial<Preferences>>(STORAGE_KEY);
        set({ preferences: { ...defaults, ...saved }, loaded: true, loadError: null });
      } else {
        const raw = localStorage.getItem(BROWSER_KEY);
        const saved = raw ? (JSON.parse(raw) as Partial<Preferences>) : undefined;
        set({ preferences: { ...defaults, ...saved }, loaded: true, loadError: null });
      }
    } catch (error) {
      logger.error('Could not load preferences', { error: String(error) });
      set({ loaded: true, loadError: String(error) });
    }
  },

  reload: async () => {
    set({ loaded: false, loadError: null });
    await get().load();
  },

  setPreference: async (key, value) => {
    set((state) => ({ preferences: { ...state.preferences, [key]: value } }));
    const preferences = get().preferences;
    try {
      if (isTauri() && store) {
        await store.set(STORAGE_KEY, preferences);
        await store.save();
      } else {
        localStorage.setItem(BROWSER_KEY, JSON.stringify(preferences));
      }
    } catch (error) {
      logger.error('Could not save preferences', { error: String(error) });
    }
  },

  addRecent: async (path) => {
    const existing = get().preferences.recentProjects.filter((entry) => entry !== path);
    await get().setPreference('recentProjects', [path, ...existing].slice(0, 8));
  },
}));
