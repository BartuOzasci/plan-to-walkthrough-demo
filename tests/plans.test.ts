/**
 * End to end: both sample drawings through DXF parsing → plan analysis → validation.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDxfText } from '../src/dxf/load';
import { analyzePlan } from '../src/plan/analyze';
import { auditFurniture } from '../src/plan/audit';
import type { FurnitureType } from '../src/plan/furniture';
import { reportFor } from '../src/plan/validate';

const load = (file: string) => parseDxfText(readFileSync(`public/${file}`, 'utf8'), `/${file}`);

describe('2+1 sample (Turkish layers, plain geometry)', () => {
  const dxf = load('2plus1_kat_plani.dxf');
  const plan = analyzePlan(dxf);
  const report = reportFor(plan, dxf);

  it('matches every reference fact', () => {
    expect(report.kind).toBe('facts');
    expect(report.totals.warn).toBe(0);
    expect(report.totals.missing).toBe(0);
    expect(report.totals.extra).toBe(0);
    expect(report.totals.ok).toBeGreaterThanOrEqual(47);
  });

  it('classifies every entity', () => {
    expect(plan.unclassified).toHaveLength(0);
  });
});

describe('1+1 sample (blocks, English layers)', () => {
  const dxf = load('sample_1plus1_blocks.dxf');
  const plan = analyzePlan(dxf);
  const report = reportFor(plan, dxf);
  const count = (k: string) => plan.openings.filter((o) => o.kind === k).length;

  it('expands the block references', () => {
    expect(dxf.messages.some((m) => /Expanded 28 block reference/.test(m))).toBe(true);
  });

  it('finds the rooms with the areas written in the drawing', () => {
    expect(plan.rooms.map((r) => r.name).sort()).toEqual(['BALCONY', 'BATHROOM', 'BEDROOM', 'HALL', 'LIVING + KITCHEN']);
    for (const r of plan.rooms.filter((x) => !x.exterior)) expect(Math.abs((r.areaText ?? 0) - r.area)).toBeLessThan(0.01);
  });

  it('finds the doors, windows and the one open passage', () => {
    expect(count('door')).toBe(4);
    expect(count('window')).toBe(6);
    expect(count('passage')).toBe(1);
    const types = plan.openings.flatMap((o) => (o.kind === 'door' ? [o.doorType] : [])).sort();
    expect(types).toEqual(['balcony', 'entrance', 'interior', 'interior']);
  });

  it('recognises the furniture and the rotated north arrow', () => {
    const types = new Set<FurnitureType>(plan.furniturePlan.placements.filter((p) => p.fromDxf).map((p) => p.type));
    for (const t of ['sofa', 'bed', 'wardrobe', 'counter', 'bathtub', 'wc', 'vanity', 'diningTable'] as FurnitureType[]) expect(types.has(t)).toBe(true);
    expect(plan.north.x).toBeCloseTo(0.5, 2);
  });

  it('reports a clean inventory', () => {
    expect(report.kind).toBe('inventory');
    expect(report.totals.warn).toBe(0);
    expect(plan.unclassified).toHaveLength(0);
  });
});

describe('furniture placement', () => {
  for (const file of ['2plus1_kat_plani.dxf', 'sample_1plus1_blocks.dxf']) {
    it(`${file}: no overlaps, nothing in a door swing or doorway, nothing outside its room`, () => {
      const plan = analyzePlan(load(file));
      expect(auditFurniture(plan)).toEqual([]);
    });
  }
});
