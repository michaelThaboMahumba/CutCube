import { isTauri } from '@tauri-apps/api/core';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import { toast } from 'sonner';
import { logger } from '@/lib/logger';
import { usePreferencesStore } from '@/stores/preferences';

interface NotifyOptions {
  title: string;
  body?: string;
  native?: boolean;
}

/**
 * Shows an in-app toast and, when available and enabled, a native OS notification.
 */
export async function notify({ title, body, native = true }: NotifyOptions) {
  toast(title, { description: body });

  if (!native || !isTauri()) return;
  if (!usePreferencesStore.getState().preferences.nativeNotifications) return;

  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      granted = (await requestPermission()) === 'granted';
    }
    if (granted) {
      sendNotification({ title, body });
    }
  } catch (error) {
    logger.warn('Native notification failed', { error: String(error) });
  }
}
