import { invoke, isTauri } from '@tauri-apps/api/core';
import { logger } from '@/lib/logger';
import { useProjectStore } from '@/stores/project';

/** Opens Settings in its own window when running in Tauri, otherwise in-app. */
export async function openSettings() {
  if (isTauri()) {
    try {
      await invoke('open_settings_window');
      return;
    } catch (error) {
      logger.warn('Could not open the settings window', { error: String(error) });
    }
  }
  useProjectStore.getState().goSettings();
}
