import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { expect } from 'vitest';
import { clamp, formatTimecode } from './format';

function parseTimecode(value: string): number {
  const parts = value.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return parts[0] * 60 + parts[1];
}

propTest(
  'formatTimecode renders a parseable time within half a second',
  property(gen.int({ min: 0, max: 360_000 }), (seconds) => {
    const rendered = formatTimecode(seconds);
    expect(rendered).toMatch(/^\d+:\d{2}(:\d{2})?$/);
    expect(Math.abs(parseTimecode(rendered) - seconds)).toBeLessThanOrEqual(0.5);
  }),
);

propTest(
  'clamp stays in range and leaves in-range values alone',
  property(
    gen.int({ min: -1000, max: 1000 }),
    gen.int({ min: -1000, max: 1000 }),
    gen.int({ min: -1000, max: 1000 }),
    (value, a, b) => {
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      const result = clamp(value, min, max);

      expect(result).toBeGreaterThanOrEqual(min);
      expect(result).toBeLessThanOrEqual(max);
      if (value >= min && value <= max) expect(result).toBe(value);
    },
  ),
);
