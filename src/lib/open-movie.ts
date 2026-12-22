import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { notify } from '@/lib/notifications';
import { useProjectStore } from '@/stores/project';

const MOVIE_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'];

/** Opens the native file picker and loads the chosen movie into the workflow. */
export async function pickAndOpenMovie() {
  if (!isTauri()) {
    await notify({
      title: 'Desktop only',
      body: 'Open movies from the desktop app.',
      native: false,
    });
    return;
  }

  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: 'Movies', extensions: MOVIE_EXTENSIONS }],
  });

  if (typeof selected === 'string') {
    await useProjectStore.getState().openMovie(selected);
  }
}
