import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { expect } from 'vitest';
import { countScenesByAsset, keptScenes, scenesForAsset } from './scene-filter';

interface TestScene {
  id: string;
  assetId: string;
  selected: boolean;
}

const sceneGen = gen
  .array(
    gen.tuple(gen.int({ min: 0, max: 2 }), gen.bool()),
    { minLength: 0, maxLength: 12 },
  )
  .map((items) =>
    items.map(([asset, selected], index) => ({
      id: `scene-${index}`,
      assetId: `asset-${asset}`,
      selected,
    })),
  );

propTest(
  'filtering by video keeps every matching scene in order',
  property(sceneGen, (scenes: TestScene[]) => {
    const assetId = 'asset-1';
    const filtered = scenesForAsset(scenes, assetId);
    const expected = scenes.filter((scene) => scene.assetId === assetId);

    expect(filtered.map((scene) => scene.id)).toEqual(expected.map((scene) => scene.id));
    expect(filtered.every((scene) => scene.assetId === assetId)).toBe(true);
    expect(scenesForAsset(scenes, null)).toEqual([]);
  }),
);

propTest(
  'grouping by video loses no scene and no order',
  property(sceneGen, (scenes: TestScene[]) => {
    const counts = countScenesByAsset(scenes);
    expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(scenes.length);

    const order: string[] = [];
    for (const scene of scenes) {
      if (!order.includes(scene.assetId)) order.push(scene.assetId);
    }

    const regrouped = order.flatMap((assetId) => scenesForAsset(scenes, assetId));
    expect(regrouped).toHaveLength(scenes.length);
    expect(regrouped.map((scene) => scene.id).sort()).toEqual(
      scenes.map((scene) => scene.id).sort(),
    );
    for (const assetId of order) {
      expect(scenesForAsset(scenes, assetId).every((scene) => scene.assetId === assetId)).toBe(
        true,
      );
    }

    const kept = keptScenes(scenes);
    expect(kept.length).toBeLessThanOrEqual(scenes.length);
    expect(kept.every((scene) => scene.selected)).toBe(true);
  }),
);
