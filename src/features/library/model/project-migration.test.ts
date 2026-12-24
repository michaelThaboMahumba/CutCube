import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { expect } from 'vitest';
import { createMediaAsset } from './media-asset';
import { migrateSnapshot } from './project-migration';

interface SavedScene {
  id: string;
  assetId?: string;
  selected: boolean;
}

propTest(
  'an old single-movie project becomes one ready video with every scene attached',
  property(
    gen.int({ min: 0, max: 10_000 }),
    gen.int({ min: 0, max: 10 }),
    (seed, count) => {
      const moviePath = `/videos/movie-${seed}.mp4`;
      const scenes: SavedScene[] = Array.from({ length: count }, (_, index) => ({
        id: `scene-${index}`,
        selected: index % 2 === 0,
      }));

      const migrated = migrateSnapshot({ moviePath, movieName: 'movie.mp4', duration: 1234, scenes });
      expect(migrated).not.toBeNull();
      const project = migrated!;

      expect(project.assets).toHaveLength(1);
      expect(project.assets[0].path).toBe(moviePath);
      expect(project.assets[0].status).toBe('ready');
      expect(project.assets[0].progress).toBe(100);
      expect(project.assets[0].sceneCount).toBe(count);
      expect(project.activeAssetId).toBe(project.assets[0].id);
      expect(project.scenes.every((scene) => scene.assetId === project.assets[0].id)).toBe(true);
      expect(project.scenes.map((scene) => scene.id)).toEqual(scenes.map((scene) => scene.id));
    },
  ),
);

propTest(
  'a multi-video project keeps its videos, selection and scene owners',
  property(
    gen.int({ min: 0, max: 5 }),
    gen.int({ min: 0, max: 5 }),
    gen.int({ min: 0, max: 6 }),
    (first, second, count) => {
      const assets = [
        createMediaAsset({ path: `/videos/a-${first}.mp4`, status: 'ready' }),
        createMediaAsset({ path: `/videos/b-${second}.mp4`, status: 'ready' }),
      ];
      const scenes: SavedScene[] = Array.from({ length: count }, (_, index) => ({
        id: `scene-${index}`,
        assetId: assets[index % 2].id,
        selected: index % 3 === 0,
      }));

      const migrated = migrateSnapshot({
        version: 2,
        assets,
        activeAssetId: assets[1].id,
        scenes,
      });
      expect(migrated).not.toBeNull();
      const project = migrated!;

      expect(project.activeAssetId).toBe(assets[1].id);
      expect(project.scenes.map((scene) => scene.assetId)).toEqual(
        scenes.map((scene) => scene.assetId),
      );
      expect(project.assets.map((asset) => asset.sceneCount)).toEqual([
        scenes.filter((scene) => scene.assetId === assets[0].id).length,
        scenes.filter((scene) => scene.assetId === assets[1].id).length,
      ]);
    },
  ),
);

propTest(
  'a snapshot with no videos is not restorable',
  property(gen.int({ min: 0, max: 10 }), (count) => {
    expect(migrateSnapshot({ scenes: Array.from({ length: count }, (_, index) => ({ id: `${index}` })) })).toBeNull();
    expect(migrateSnapshot({ moviePath: null, scenes: [] })).toBeNull();
  }),
);
