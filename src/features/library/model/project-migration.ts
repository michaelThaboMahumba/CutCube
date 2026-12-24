import { createMediaAsset, type MediaAsset } from './media-asset';

/** Minimal shape needed to bring an old project forward. */
export interface RestorableScene {
  id: string;
  assetId?: string;
}

export interface SnapshotLike<T extends RestorableScene> {
  version?: number;
  moviePath?: string | null;
  movieName?: string | null;
  duration?: number;
  assets?: MediaAsset[];
  activeAssetId?: string | null;
  scenes?: T[];
}

export interface MigratedProject<T extends RestorableScene> {
  assets: MediaAsset[];
  activeAssetId: string;
  scenes: Array<T & { assetId: string }>;
}

/**
 * Brings a saved project up to the multi-video shape:
 * - version 1 (one `moviePath`) becomes a single ready asset;
 * - every scene gets an `assetId`, preferring a known one;
 * - scene counts on the assets match the saved scenes.
 * Returns null when there is nothing restorable.
 */
export function migrateSnapshot<T extends RestorableScene>(
  snapshot: SnapshotLike<T>,
): MigratedProject<T> | null {
  const scenes = Array.isArray(snapshot.scenes) ? snapshot.scenes : [];
  let assets = Array.isArray(snapshot.assets) ? snapshot.assets : [];

  if (assets.length === 0 && snapshot.moviePath) {
    assets = [
      createMediaAsset({
        path: snapshot.moviePath,
        name: snapshot.movieName ?? undefined,
        durationSeconds: snapshot.duration ?? 0,
        status: 'ready',
        progress: 100,
        sceneCount: scenes.length,
      }),
    ];
  }

  if (assets.length === 0) return null;

  const activeAssetId = assets.some((asset) => asset.id === snapshot.activeAssetId)
    ? (snapshot.activeAssetId as string)
    : assets[0].id;

  const migrated = scenes.map((scene) => {
    const known = scene.assetId && assets.some((asset) => asset.id === scene.assetId);
    return { ...scene, assetId: known ? (scene.assetId as string) : activeAssetId };
  });

  const counted = assets.map((asset) => ({
    ...asset,
    sceneCount: migrated.filter((scene) => scene.assetId === asset.id).length,
  }));

  return { assets: counted, activeAssetId, scenes: migrated };
}
