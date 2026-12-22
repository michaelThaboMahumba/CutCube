import { isTauri } from '@tauri-apps/api/core';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { toast } from 'sonner';
import { logger } from '@/lib/logger';
import { useUpdateStore } from '@/stores/updates';

async function installUpdate(update: Update) {
  const toastId = toast.loading('Downloading update…');
  try {
    await update.downloadAndInstall();
    useUpdateStore.getState().setReadyVersion(null);
    toast.success('Update installed. Restarting…', { id: toastId });
    await relaunch();
  } catch (error) {
    logger.error('Update install failed', { error: String(error) });
    toast.error('Update failed to install.', { id: toastId });
  }
}

export async function checkForUpdates({ silent = false } = {}) {
  if (!isTauri()) {
    if (!silent) toast.info('Update checks run in the desktop app.');
    return null;
  }

  try {
    const update = await check();
    if (!update) {
      if (!silent) toast.success('You are up to date.');
      return null;
    }

    toast(`Update ${update.version} available`, {
      description: update.body ?? 'A new version of CutCube is ready.',
      duration: Infinity,
      action: {
        label: 'Install',
        onClick: () => {
          void installUpdate(update);
        },
      },
    });
    useUpdateStore.getState().setReadyVersion(update.version);
    return update;
  } catch (error) {
    logger.warn('Update check failed', { error: String(error) });
    if (!silent) toast.error('Could not check for updates.');
    return null;
  }
}
