import { describe, expect, it } from 'vitest';
import { ringRects, solarPosition } from '../src/build/lights';

describe('solar position', () => {
  it('puts the noon sun due south at the expected height', () => {
    const p = solarPosition(12, 41, 172);
    expect(p.bearing).toBeCloseTo(180, 0);
    expect(p.elevation).toBeCloseTo(90 - 41 + 23.44, 0);
  });

  it('rises in the east and sets in the west', () => {
    expect(solarPosition(8, 41, 172).bearing).toBeLessThan(180);
    expect(solarPosition(16, 41, 172).bearing).toBeGreaterThan(180);
    expect(solarPosition(23, 41, 172).elevation).toBeLessThan(0);
  });
});

describe('room light masks', () => {
  it('covers an L-shaped room with rectangles of the same area', () => {
    const ring = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 5 },
      { x: 0, y: 5 },
    ];
    const rects = ringRects(ring);
    const area = rects.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);
    expect(area).toBeCloseTo(4 * 2 + 2 * 3);
    expect(rects).toHaveLength(2);
  });
});
