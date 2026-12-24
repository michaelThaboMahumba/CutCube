import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { expect } from 'vitest';
import {
  analysisLabel,
  analysisSummary,
  assetIdForPath,
  clampProgress,
  createMediaAsset,
  isAssetBusy,
  type AssetStatus,
  type MediaAsset,
} from './media-asset';

const STATUSES: AssetStatus[] = ['waiting', 'reading', 'finding', 'ready', 'error'];

const assetGen = gen
  .tuple(
    gen.int({ min: 0, max: STATUSES.length - 1 }),
    gen.int({ min: -50, max: 150 }),
    gen.int({ min: 0, max: 1000 }),
  )
  .map(([status, progress, seed]) =>
    createMediaAsset({
      path: `/videos/clip-${seed}.mp4`,
      status: STATUSES[status],
      progress,
      durationSeconds: seed,
    }),
  );

propTest(
  'clampProgress always lands in 0..100',
  property(gen.int({ min: -1_000_000, max: 1_000_000 }), (value) => {
    const result = clampProgress(value);
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThanOrEqual(100);
    expect(Number.isInteger(result)).toBe(true);
  }),
);

propTest(
  'a video keeps its id whatever else the asset says',
  property(
    gen.int({ min: 0, max: 10_000 }),
    gen.int({ min: 0, max: STATUSES.length - 1 }),
    (seed, status) => {
      const path = `/videos/clip-${seed}.mp4`;
      const first = createMediaAsset({ path, name: 'a.mp4', status: STATUSES[status] });
      const second = createMediaAsset({ path, name: 'renamed.mp4', progress: 42 });
      expect(first.id).toBe(second.id);
      expect(first.id).toBe(assetIdForPath(path));
    },
  ),
);

propTest(
  'the analysis summary never reports more busy videos than it has',
  property(gen.array(assetGen, { minLength: 0, maxLength: 6 }), (assets: MediaAsset[]) => {
    const summary = analysisSummary(assets);
    expect(summary.total).toBe(assets.length);
    expect(summary.busy).toBe(assets.filter(isAssetBusy).length);
    expect(summary.busy).toBeLessThanOrEqual(summary.total);
    expect(summary.progress).toBeGreaterThanOrEqual(0);
    expect(summary.progress).toBeLessThanOrEqual(100);

    const label = analysisLabel(assets);
    if (summary.busy === 0) {
      expect(label).toBeNull();
    } else {
      expect(label).toContain(`${summary.busy} of ${summary.total}`);
    }
  }),
);
