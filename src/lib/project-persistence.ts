import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  useProjectStore,
  type ExportFormat,
  type MixSettings,
  type Scene,
  type VoiceoverState,
  type WorkflowStep,
} from '@/stores/project';
import { migrateSnapshot } from '@/features/library/model/project-migration';
import type { MediaAsset } from '@/features/library/model/media-asset';
import {
  lastProjectRoot,
  rememberProjectRoot,
  type ProjectLayout,
} from '@/lib/project-root';

const STORAGE_KEY = 'cutcube.last-project';
const SNAPSHOT_VERSION = 2;

type SavedScene = Omit<Scene, 'assetId'> & { assetId?: string };

interface ProjectSnapshot {
  version: number;
  assets: MediaAsset[];
  activeAssetId: string | null;
  scenes: SavedScene[];
  activeSceneId: string | null;
  mix: MixSettings;
  format: ExportFormat;
  voiceover: VoiceoverState;
  completed: Partial<Record<WorkflowStep, boolean>>;
  savedAt: number;
  // Version 1 fields, kept so old projects still open.
  moviePath?: string;
  movieName?: string | null;
  duration?: number;
}

function parseSnapshot(raw: string): ProjectSnapshot | null {
  try {
    return JSON.parse(raw) as ProjectSnapshot;
  } catch {
    return null;
  }
}

async function readSaved(root: string | null): Promise<ProjectSnapshot | null> {
  if (!isTauri()) {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? parseSnapshot(raw) : null;
  }

  const raw = await invoke<string | null>('project_load', { root });
  if (raw) return parseSnapshot(raw);

  // One-time upgrade from before the database migration. Only for the
  // folder-less project; a project folder owns its own document.
  if (root) return null;
  const legacy = localStorage.getItem(STORAGE_KEY);
  if (!legacy) return null;
  try {
    await invoke('project_save', { snapshot: legacy, root: null });
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Keep the legacy copy; it is retried on the next launch.
  }
  return parseSnapshot(legacy);
}

let pendingWrite: Promise<void> = Promise.resolve();

async function writeSaved(snapshot: ProjectSnapshot, root: string | null): Promise<void> {
  const raw = JSON.stringify(snapshot);
  const write = async () => {
    if (isTauri()) {
      await invoke('project_save', { snapshot: raw, root });
    } else {
      localStorage.setItem(STORAGE_KEY, raw);
    }
  };
  // Serialise writes so an older autosave can never land after a newer one.
  pendingWrite = pendingWrite.catch(() => undefined).then(write);
  return pendingWrite;
}

/** Saves the current project snapshot and updates the footer save state. */
export async function saveProjectNow(): Promise<boolean> {
  const state = useProjectStore.getState();
  if (state.assets.length === 0) return false;

  state.setSaveState('saving');
  try {
    const snapshot: ProjectSnapshot = {
      version: SNAPSHOT_VERSION,
      assets: state.assets,
      activeAssetId: state.activeAssetId,
      scenes: state.scenes,
      activeSceneId: state.activeSceneId,
      mix: state.mix,
      format: state.format,
      voiceover: state.voiceover,
      completed: state.completed,
      savedAt: Date.now(),
    };
    await writeSaved(snapshot, state.projectRoot);
    useProjectStore.getState().setSaveState('saved');
    return true;
  } catch (error) {
    useProjectStore.getState().setSaveState('failed', String(error));
    return false;
  }
}

/** Restores the project document stored for a folder (or the app-wide one). */
export async function restoreProjectAt(root: string | null): Promise<boolean> {
  if (isTauri() && root) {
    try {
      const layout = await invoke<ProjectLayout>('prepare_project', { root });
      useProjectStore.setState({
        projectRoot: layout.root,
        projectExportsDir: layout.exports,
      });
      rememberProjectRoot(layout.root);
    } catch {
      // The folder was moved or deleted: forget it.
      rememberProjectRoot(null);
      return false;
    }
  }

  let snapshot: ProjectSnapshot | null;
  try {
    snapshot = await readSaved(root);
  } catch {
    return false;
  }
  if (!snapshot) return false;

  try {
    const migrated = migrateSnapshot<SavedScene>(snapshot);
    if (!migrated || migrated.scenes.length === 0) return false;

    useProjectStore.setState({
      view: 'editor',
      phase: 'ready',
      assets: migrated.assets,
      activeAssetId: migrated.activeAssetId,
      scenes: migrated.scenes,
      activeSceneId: snapshot.activeSceneId ?? migrated.scenes[0]?.id ?? null,
      mix: snapshot.mix,
      format: snapshot.format,
      voiceover: snapshot.voiceover,
      completed: snapshot.completed ?? {},
      saveState: 'saved',
      lastSavedAt: snapshot.savedAt,
      status: 'Project restored.',
    });
    return true;
  } catch {
    return false;
  }
}

/** Restores the last project, from its folder when there is one. */
export async function restoreLastProject(): Promise<boolean> {
  return restoreProjectAt(lastProjectRoot());
}

export async function clearLastProject(): Promise<void> {
  const root = useProjectStore.getState().projectRoot ?? lastProjectRoot();
  if (isTauri()) {
    await invoke('project_clear', { root }).catch(() => undefined);
  }
  rememberProjectRoot(null);
  localStorage.removeItem(STORAGE_KEY);
}
