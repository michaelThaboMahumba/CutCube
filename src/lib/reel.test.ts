import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { expect } from 'vitest';
import { buildReelClips, reelDuration, sourceTimeAt } from './reel';

const sceneGen = gen
  .tuple(gen.int({ min: 0, max: 10 }), gen.int({ min: 0, max: 10 }), gen.bool())
  .map(([a, b, selected]) => ({
    id: `scene-${Math.min(a, b)}-${Math.max(a, b)}`,
    title: 'scene',
    trimStart: Math.min(a, b),
    trimEnd: Math.max(a, b),
    selected,
  }));

propTest(
  'reel clips are contiguous and preserve every trim',
  property(gen.array(sceneGen, { minLength: 0, maxLength: 8 }), (scenes) => {
    const clips = buildReelClips(scenes);

    let cursor = 0;
    for (const clip of clips) {
      expect(clip.reelStart).toBeCloseTo(cursor);
      expect(clip.reelEnd - clip.reelStart).toBeCloseTo(clip.sourceEnd - clip.sourceStart);
      expect(clip.sourceEnd).toBeGreaterThan(clip.sourceStart);
      cursor = clip.reelEnd;
    }

    expect(reelDuration(clips)).toBeCloseTo(cursor);
    expect(clips.length).toBeLessThanOrEqual(scenes.filter((scene) => scene.selected).length);
  }),
);

propTest(
  'mapping a reel time lands inside that clip and clamps at the edges',
  property(
    gen.array(sceneGen, { minLength: 1, maxLength: 8 }),
    gen.int({ min: 0, max: 100 }),
    (scenes, position) => {
      const clips = buildReelClips(scenes);
      const total = reelDuration(clips);
      if (total <= 0) return;

      const time = (position / 100) * total;
      const clip =
        clips.find((entry) => time >= entry.reelStart && time < entry.reelEnd) ??
        clips[clips.length - 1];
      const mapped = sourceTimeAt(clips, time);

      expect(mapped).not.toBeNull();
      expect(mapped as number).toBeGreaterThanOrEqual(clip.sourceStart - 1e-9);
      expect(mapped as number).toBeLessThanOrEqual(clip.sourceEnd + 1e-9);

      expect(sourceTimeAt(clips, -5)).toBe(clips[0].sourceStart);
      expect(sourceTimeAt(clips, total + 5)).toBe(clips[clips.length - 1].sourceEnd);
    },
  ),
);
