import type { StateCreator } from 'zustand';
import type { MediaAsset } from '@/features/library/model/media-asset';

export type WorkflowStep = 'scenes' | 'trim' | 'script' | 'voiceover' | 'mix' | 'format';
export type AppView = 'launch' | 'editor' | 'settings';
export type EditorPhase =
  'empty' | 'loading' | 'analyzing' | 'ready' | 'error' | 'cancelled' | 'exporting' | 'exported';
export type ExportFormat = 'vertical' | 'horizontal';

export interface Scene {
  id: string;
  assetId: string;
  title: string;
  start: number;
  end: number;
  trimStart: number;
  trimEnd: number;
  selected: boolean;
  script: string;
}

export interface MixSettings {
  narration: number;
  movie: number;
  music: number;
  ducking: boolean;
}

export interface VoiceoverState {
  recorded: boolean;
  path: string | null;
  generated: boolean;
  durationSeconds: number;
}

export interface ExportResult {
  folder: string;
  videoPath: string | null;
  warning: string | null;
}

export interface ProjectState {
  view: AppView;
  phase: EditorPhase;
  activeStep: WorkflowStep;
  completed: Partial<Record<WorkflowStep, boolean>>;
  assets: MediaAsset[];
  activeAssetId: string | null;
  projectRoot: string | null;
  projectExportsDir: string | null;
  scenes: Scene[];
  activeSceneId: string | null;
  thumbnails: Record<string, string>;
  waveform: number[];
  waveformLoading: boolean;
  thumbnailsLoading: boolean;
  format: ExportFormat;
  exportFormat: ExportFormat;
  mix: MixSettings;
  voiceover: VoiceoverState;
  exportProgress: number;
  exportPath: string | null;
  exportVideoPath: string | null;
  exportWarning: string | null;
  exportRun: number;
  saveState: 'saved' | 'saving' | 'failed';
  saveError: string | null;
  lastSavedAt: number | null;
  error: string | null;
  status: string;
  exportDialogOpen: boolean;

  setView: (view: AppView) => void;
  setStep: (step: WorkflowStep) => void;
  openMovie: (path: string) => Promise<void>;
  openVideos: (paths: string[]) => Promise<void>;
  setProject: (root: string, exportsDir: string) => void;
  analyzeAsset: (id: string) => Promise<void>;
  verifyAssets: () => Promise<void>;
  selectAsset: (id: string) => void;
  retryAsset: (id: string) => Promise<void>;
  resumeAnalysis: () => void;
  newProject: () => void;
  goLaunch: () => void;
  goSettings: () => void;
  selectScene: (id: string) => void;
  toggleScene: (id: string) => void;
  setSceneTrim: (id: string, trimStart: number, trimEnd: number) => void;
  splitActiveScene: (sourceTime: number) => void;
  saveTrim: () => void;
  setSceneScript: (id: string, script: string) => void;
  saveScript: () => void;
  loadThumbnails: (sceneIds?: string[]) => Promise<void>;
  loadWaveform: () => Promise<void>;
  setFormat: (format: ExportFormat) => void;
  setMix: (patch: Partial<MixSettings>) => void;
  saveMix: () => void;
  setVoiceover: (patch: Partial<VoiceoverState>) => void;
  completeStep: (step: WorkflowStep) => void;
  startExport: (format: ExportFormat) => Promise<void>;
  cancelExport: () => void;
  cancelAnalysis: () => Promise<void>;
  retryAnalysis: () => Promise<void>;
  setSaveState: (state: 'saved' | 'saving' | 'failed', error?: string | null) => void;
  dismissError: () => void;
  openExportDialog: () => void;
  closeExportDialog: () => void;
  resetEditor: () => void;
}

export type ProjectSlice<Keys extends keyof ProjectState> = StateCreator<
  ProjectState,
  [],
  [],
  Pick<ProjectState, Keys>
>;
