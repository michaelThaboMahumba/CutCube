import { invoke, isTauri } from '@tauri-apps/api/core';
import { APP_RELEASES_URL } from '@/lib/app-info';
import { openExternal } from '@/lib/links';

export async function openReleaseNotes() {
  if (isTauri()) {
    try {
      await invoke('open_release_notes_window');
      return;
    } catch {
      // fall through to the browser
    }
  }

  await openExternal(APP_RELEASES_URL);
}
