import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { notify } from '@/lib/notifications';
import { restoreProjectAt } from '@/lib/project-persistence';
import type { ProjectLayout } from '@/lib/project-root';
import { useProjectStore } from '@/stores/project';

const MOVIE_EXTENSIONS = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'];

interface ScannedVideo {
  path: string;
  name: string;
  sizeBytes: number;
}

/** Picks one or more videos and adds them to the library. */
export async function pickAndOpenVideos() {
  if (!isTauri()) {
    await notify({
      title: 'Desktop only',
      body: 'Open videos from the desktop app.',
      native: false,
    });
    return;
  }

  const selected = await open({
    multiple: true,
    directory: false,
    filters: [{ name: 'Videos', extensions: MOVIE_EXTENSIONS }],
  });

  const paths =
    typeof selected === 'string' ? [selected] : Array.isArray(selected) ? selected : [];
  if (paths.length > 0) await useProjectStore.getState().openVideos(paths);
}

/**
 * Picks a folder and opens it as a project. The folder may be empty or hold
 * videos; source media stays there and generated assets go to its hidden
 * `.cutcube` workspace.
 */
export async function pickAndOpenFolder() {
  if (!isTauri()) {
    await notify({
      title: 'Desktop only',
      body: 'Open folders from the desktop app.',
      native: false,
    });
    return;
  }

  const folder = await open({
    directory: true,
    multiple: false,
    title: 'Open a project folder',
  });
  if (typeof folder !== 'string') return;

  let layout: ProjectLayout;
  try {
    layout = await invoke<ProjectLayout>('prepare_project', { root: folder });
  } catch (error) {
    await notify({
      title: 'Could not open that folder',
      body: String(error),
      native: false,
    });
    return;
  }

  useProjectStore.getState().setProject(layout.root, layout.exports);
  await restoreProjectAt(layout.root);

  try {
    const found = await invoke<ScannedVideo[]>('scan_videos', { folder: layout.root });
    if (found.length > 0) {
      await useProjectStore.getState().openVideos(found.map((video) => video.path));
    } else if (useProjectStore.getState().assets.length === 0) {
      useProjectStore.setState({
        phase: 'empty',
        status: 'Empty project folder. Add videos to it and reopen.',
      });
    }
  } catch (error) {
    await notify({
      title: 'Could not scan the folder',
      body: String(error),
      native: false,
    });
  }
}
