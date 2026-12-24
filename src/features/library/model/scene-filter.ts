/** Anything that remembers which video it came from. */
export interface AssetTagged {
  assetId: string;
}

/** Scenes of one video, in the order they were detected. */
export function scenesForAsset<T extends AssetTagged>(scenes: T[], assetId: string | null): T[] {
  if (!assetId) return [];
  return scenes.filter((scene) => scene.assetId === assetId);
}

export function countScenesByAsset<T extends AssetTagged>(scenes: T[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const scene of scenes) {
    counts[scene.assetId] = (counts[scene.assetId] ?? 0) + 1;
  }
  return counts;
}

export function keptScenes<T extends AssetTagged & { selected: boolean }>(scenes: T[]): T[] {
  return scenes.filter((scene) => scene.selected);
}
