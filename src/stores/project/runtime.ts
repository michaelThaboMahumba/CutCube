import type { ProjectState } from './types';

let analysisQueue: Promise<void> = Promise.resolve();
let runningAssetId: string | null = null;
const assetRuns = new Map<string, number>();

export function bumpAssetRun(id: string): number {
  const run = (assetRuns.get(id) ?? 0) + 1;
  assetRuns.set(id, run);
  return run;
}

export function currentAssetRun(id: string): number {
  return assetRuns.get(id) ?? 0;
}

export function setRunningAsset(id: string | null) {
  runningAssetId = id;
}

export function getRunningAsset() {
  return runningAssetId;
}

export function enqueueAnalysis(id: string, get: () => ProjectState) {
  analysisQueue = analysisQueue.then(
    () => get().analyzeAsset(id),
    () => get().analyzeAsset(id),
  );
}
