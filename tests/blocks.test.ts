import { describe, expect, it } from 'vitest';
import { compose, insertTransform, MIRROR_X, transformEntity } from '../src/dxf/blocks';
import type { DxfArc, DxfLine } from '../src/dxf/entities';

const arc: DxfArc = { handle: 'A', layer: '0', dxfType: 'ARC', kind: 'arc', center: { x: 0, y: 0 }, radius: 1, startAngle: 0, endAngle: Math.PI / 2 };
const line: DxfLine = { handle: 'L', layer: '0', dxfType: 'LINE', kind: 'line', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } };

describe('block transforms', () => {
  it('places, scales and rotates a block', () => {
    const m = insertTransform({ x: 5, y: 2 }, { x: 0, y: 0 }, 2, 2, Math.PI / 2);
    const t = transformEntity(line, m, 8);
    if (t.kind !== 'line') throw new Error('expected a line');
    expect(t.a.x).toBeCloseTo(5);
    expect(t.a.y).toBeCloseTo(2);
    expect(t.b.x).toBeCloseTo(5);
    expect(t.b.y).toBeCloseTo(4);
  });

  it('keeps arcs counter-clockwise when mirrored', () => {
    const t = transformEntity(arc, insertTransform({ x: 0, y: 0 }, { x: 0, y: 0 }, 0.8, -0.8, 0), 8);
    if (t.kind !== 'arc') throw new Error('expected an arc');
    expect(t.radius).toBeCloseTo(0.8);
    // The quarter from +x to +y, mirrored in y, covers −90° … 0°.
    expect(t.startAngle).toBeCloseTo(-Math.PI / 2);
    expect(t.endAngle).toBeCloseTo(0);
  });

  it('turns arcs into polylines under non-uniform scale', () => {
    const t = transformEntity(arc, insertTransform({ x: 0, y: 0 }, { x: 0, y: 0 }, 2, 1, 0), 8);
    expect(t.kind).toBe('polyline');
  });

  it('composes transforms (right one first)', () => {
    const m = compose(MIRROR_X, insertTransform({ x: 1, y: 0 }, { x: 0, y: 0 }, 1, 1, 0));
    const t = transformEntity(line, m, 8);
    if (t.kind !== 'line') throw new Error('expected a line');
    expect(t.a.x).toBeCloseTo(-1);
    expect(t.b.x).toBeCloseTo(-2);
  });
});
