import { create } from 'zustand';
import { createAnalysisActions } from './analysis-actions';
import { createCoreActions } from './core-actions';
import { createEditingActions } from './editing-actions';
import { createExportActions } from './export-actions';
import { createLibraryActions } from './library-actions';
import type { ProjectState } from './types';

type ProjectActions =
  | 'setView'
  | 'setStep'
  | 'openMovie'
  | 'openVideos'
  | 'setProject'
  | 'analyzeAsset'
  | 'verifyAssets'
  | 'selectAsset'
  | 'retryAsset'
  | 'resumeAnalysis'
  | 'newProject'
  | 'goLaunch'
  | 'goSettings'
  | 'selectScene'
  | 'toggleScene'
  | 'setSceneTrim'
  | 'splitActiveScene'
  | 'saveTrim'
  | 'setSceneScript'
  | 'saveScript'
  | 'loadThumbnails'
  | 'loadWaveform'
  | 'setFormat'
  | 'setMix'
  | 'saveMix'
  | 'setVoiceover'
  | 'completeStep'
  | 'startExport'
  | 'cancelExport'
  | 'cancelAnalysis'
  | 'retryAnalysis'
  | 'setSaveState'
  | 'dismissError'
  | 'openExportDialog'
  | 'closeExportDialog'
  | 'resetEditor';

const initialState: Omit<ProjectState, ProjectActions> = {
  view: 'launch',
  phase: 'empty',
  activeStep: 'scenes',
  completed: {},
  assets: [],
  activeAssetId: null,
  projectRoot: null,
  projectExportsDir: null,
  scenes: [],
  activeSceneId: null,
  thumbnails: {},
  thumbnailsLoading: false,
  waveform: [],
  waveformLoading: false,
  format: 'vertical',
  exportFormat: 'vertical',
  mix: { narration: 80, movie: 35, music: 20, ducking: true },
  voiceover: { recorded: false, path: null, generated: false, durationSeconds: 0 },
  exportProgress: 0,
  exportPath: null,
  exportVideoPath: null,
  exportWarning: null,
  exportRun: 0,
  saveState: 'saved',
  saveError: null,
  lastSavedAt: null,
  error: null,
  status: 'Ready. No videos loaded.',
  exportDialogOpen: false,
};

export const useProjectStore = create<ProjectState>()((...args) => ({
  ...initialState,
  ...createCoreActions(...args),
  ...createLibraryActions(...args),
  ...createAnalysisActions(...args),
  ...createEditingActions(...args),
  ...createExportActions(...args),
}));
