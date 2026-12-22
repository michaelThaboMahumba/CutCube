import {
  useProjectStore,
  type ExportFormat,
  type MixSettings,
  type Scene,
  type VoiceoverState,
  type WorkflowStep,
} from '@/stores/project';

const STORAGE_KEY = 'cutcube.last-project';

interface ProjectSnapshot {
  moviePath: string;
  movieName: string | null;
  duration: number;
  scenes: Scene[];
  activeSceneId: string | null;
  mix: MixSettings;
  format: ExportFormat;
  voiceover: VoiceoverState;
  completed: Partial<Record<WorkflowStep, boolean>>;
  savedAt: number;
}

/** Saves the current project snapshot and updates the footer save state. */
export function saveProjectNow(): boolean {
  const state = useProjectStore.getState();
  if (!state.moviePath) return false;

  state.setSaveState('saving');
  try {
    const snapshot: ProjectSnapshot = {
      moviePath: state.moviePath,
      movieName: state.movieName,
      duration: state.duration,
      scenes: state.scenes,
      activeSceneId: state.activeSceneId,
      mix: state.mix,
      format: state.format,
      voiceover: state.voiceover,
      completed: state.completed,
      savedAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    useProjectStore.getState().setSaveState('saved');
    return true;
  } catch (error) {
    useProjectStore.getState().setSaveState('failed', String(error));
    return false;
  }
}

/** Restores the last autosaved project, if any. */
export function restoreLastProject(): boolean {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return false;

  try {
    const snapshot = JSON.parse(raw) as ProjectSnapshot;
    if (!snapshot.moviePath || !Array.isArray(snapshot.scenes) || snapshot.scenes.length === 0) {
      return false;
    }

    useProjectStore.setState({
      view: 'editor',
      phase: 'ready',
      moviePath: snapshot.moviePath,
      movieName: snapshot.movieName,
      duration: snapshot.duration,
      scenes: snapshot.scenes,
      activeSceneId: snapshot.activeSceneId ?? snapshot.scenes[0]?.id ?? null,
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

export function clearLastProject() {
  localStorage.removeItem(STORAGE_KEY);
}
