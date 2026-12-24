import { baseName, clamp, formatTimecode } from '@/lib/format';

/** Where a video is in the analysis queue. */
export type AssetStatus = 'waiting' | 'reading' | 'finding' | 'ready' | 'error' | 'cancelled';

export interface MediaAsset {
  id: string;
  path: string;
  name: string;
  sizeBytes: number;
  durationSeconds: number;
  width: number;
  height: number;
  status: AssetStatus;
  progress: number;
  sceneCount: number;
  error: string | null;
}

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v']);

/** True when a dropped path looks like a video file rather than a folder. */
export function isVideoPath(path: string): boolean {
  const name = baseName(path);
  const dot = name.lastIndexOf('.');
  return dot > 0 && VIDEO_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/**
 * Stable, short id for a video path (FNV-1a). The same file keeps the same id
 * across launches, so saved scenes stay attached to their source video.
 */
export function assetIdForPath(path: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < path.length; index += 1) {
    hash ^= path.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `asset-${(hash >>> 0).toString(36)}`;
}

export interface MediaAssetInput {
  path: string;
  name?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
  status?: AssetStatus;
  progress?: number;
  sceneCount?: number;
  error?: string | null;
}

export function createMediaAsset(input: MediaAssetInput): MediaAsset {
  const status = input.status ?? 'waiting';
  return {
    id: assetIdForPath(input.path),
    path: input.path,
    name: input.name ?? baseName(input.path),
    sizeBytes: input.sizeBytes ?? 0,
    durationSeconds: input.durationSeconds ?? 0,
    width: input.width ?? 0,
    height: input.height ?? 0,
    status,
    progress: status === 'ready' ? 100 : clampProgress(input.progress ?? 0),
    sceneCount: input.sceneCount ?? 0,
    error: input.error ?? null,
  };
}

/** Always a whole number from 0 to 100, even for NaN or Infinity. */
export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return clamp(Math.round(value), 0, 100);
}

export function isAssetBusy(asset: MediaAsset): boolean {
  return asset.status === 'waiting' || asset.status === 'reading' || asset.status === 'finding';
}

/** Short status word shown under a video name. */
export function assetStatusLabel(asset: MediaAsset): string {
  switch (asset.status) {
    case 'waiting':
      return 'Waiting';
    case 'reading':
      return 'Reading';
    case 'finding':
      return 'Finding scenes';
    case 'error':
      return 'Could not read';
    case 'cancelled':
      return 'Stopped';
    case 'ready':
      return `${asset.sceneCount} ${asset.sceneCount === 1 ? 'scene' : 'scenes'}`;
  }
}

/** `23:41 · 276 scenes`, or just the status before the length is known. */
export function assetMeta(asset: MediaAsset): string {
  return asset.durationSeconds > 0
    ? `${formatTimecode(asset.durationSeconds)} · ${assetStatusLabel(asset)}`
    : assetStatusLabel(asset);
}

export interface AnalysisSummary {
  total: number;
  busy: number;
  progress: number;
}

export function analysisSummary(assets: MediaAsset[]): AnalysisSummary {
  const total = assets.length;
  const busy = assets.filter(isAssetBusy).length;
  const progress =
    total === 0
      ? 0
      : Math.round(
          assets.reduce((sum, asset) => sum + clampProgress(asset.progress), 0) / total,
        );
  return { total, busy, progress };
}

/** The status-bar line, e.g. `Analysing 2 of 3 videos · 64%`. Null when idle. */
export function analysisLabel(assets: MediaAsset[]): string | null {
  const { total, busy, progress } = analysisSummary(assets);
  if (busy === 0) return null;
  return `Analysing ${busy} of ${total} ${total === 1 ? 'video' : 'videos'} · ${progress}%`;
}
