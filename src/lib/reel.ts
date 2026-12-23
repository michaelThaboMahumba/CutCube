export interface ReelClip {
  sceneId: string;
  title: string;
  sourceStart: number;
  sourceEnd: number;
  reelStart: number;
  reelEnd: number;
}

interface ReelSceneInput {
  id: string;
  title: string;
  trimStart: number;
  trimEnd: number;
  selected: boolean;
}

/** Concatenates the kept scenes into the reel timeline. */
export function buildReelClips(scenes: ReelSceneInput[]): ReelClip[] {
  const clips: ReelClip[] = [];
  let cursor = 0;

  for (const scene of scenes) {
    if (!scene.selected) continue;
    const length = Math.max(0, scene.trimEnd - scene.trimStart);
    if (length <= 0) continue;

    clips.push({
      sceneId: scene.id,
      title: scene.title,
      sourceStart: scene.trimStart,
      sourceEnd: scene.trimEnd,
      reelStart: cursor,
      reelEnd: cursor + length,
    });
    cursor += length;
  }

  return clips;
}

export function reelDuration(clips: ReelClip[]): number {
  return clips.length > 0 ? clips[clips.length - 1].reelEnd : 0;
}

/** Maps a time on the reel timeline back to a time in the source movie. */
export function sourceTimeAt(clips: ReelClip[], reelTime: number): number | null {
  if (clips.length === 0) return null;
  if (reelTime < clips[0].reelStart) return clips[0].sourceStart;

  const clip =
    clips.find((entry) => reelTime >= entry.reelStart && reelTime < entry.reelEnd) ??
    clips[clips.length - 1];
  const offset = Math.min(Math.max(reelTime - clip.reelStart, 0), clip.reelEnd - clip.reelStart);
  return clip.sourceStart + offset;
}
