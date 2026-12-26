import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { describe, expect, it } from 'vitest';
import { type Scene, useProjectStore } from './project';

function sceneWithTrim(start: number, end: number): Scene {
  return {
    id: 'scene-1',
    assetId: 'asset-1',
    title: 'Scene',
    start: 0,
    end: 10,
    trimStart: start,
    trimEnd: end,
    selected: true,
    script: '',
  };
}

describe('project scene trims', () => {
  it('keeps a minimum half-second when both trim endpoints cross', () => {
    useProjectStore.setState({ scenes: [sceneWithTrim(2, 8)] });

    useProjectStore.getState().setSceneTrim('scene-1', 8, 2);

    const scene = useProjectStore.getState().scenes[0];
    expect(scene.trimStart).toBeLessThanOrEqual(scene.trimEnd - 0.5);
  });
});

propTest(
  'setSceneTrim always keeps ordered endpoints within the source scene',
  property(
    gen.tuple(
      gen.int({ min: 1, max: 10 }),
      gen.int({ min: 0, max: 10 }),
      gen.int({ min: 0, max: 10 }),
    ),
    ([duration, startBucket, endBucket]) => {
      const requestedStart = (duration * startBucket) / 10;
      const requestedEnd = (duration * endBucket) / 10;
      const scene: Scene = {
        ...sceneWithTrim(0, duration),
        end: duration,
      };
      useProjectStore.setState({ scenes: [scene] });

      useProjectStore.getState().setSceneTrim('scene-1', requestedStart, requestedEnd);

      const result = useProjectStore.getState().scenes[0];
      expect(result.trimStart).toBeGreaterThanOrEqual(result.start);
      expect(result.trimEnd).toBeLessThanOrEqual(result.end);
      expect(result.trimEnd - result.trimStart).toBeGreaterThanOrEqual(0.5 - 1e-9);
    },
  ).example([[1, 1, 0]]),
);
