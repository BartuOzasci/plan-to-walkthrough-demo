/**
 * Furniture plan audit: pieces that overlap, stand in a door's swing, block a doorway / passage,
 * or stick out of their room. Uses each piece's effective footprint: the DXF / planned frame, or
 * the real size of its GLTF model when that is larger (CONFIG.furniture.models[...].size).
 */
import { CONFIG } from '../config';
import { doorZones, zoneOverlap } from './doorzones';
import { type FurnitureType, frameAt, frameRect, type Placement } from './furniture';
import { intersection, type Poly, pointInPoly, polyArea, polyFromRect, type Rect } from './geom';
import type { PlanModel } from './model';

export interface AuditIssue {
  kind: 'overlap' | 'doorSwing' | 'doorway' | 'outside';
  a: string;
  b?: string;
  detail: string;
}

/** Not on the floor, or meant to overlap others (rugs under furniture, curtains at windows…). */
const NOT_FLOOR = new Set<FurnitureType>(['rug', 'art', 'curtain', 'pendant', 'towelRail', 'coatRack']);
/** Seating that tucks under its table by design. */
const TUCKED: [FurnitureType, FurnitureType[]][] = [
  ['diningChair', ['diningTable']],
  ['barStool', ['island', 'counter']],
  ['deskChair', ['desk']],
  ['balconyChair', ['balconyTable']],
];

const label = (p: Placement): string => `${p.id} ${p.type}`;
const area = (polys: Poly[]): number => polys.reduce((s, p) => s + polyArea(p), 0);

/** Effective floor footprint of a placement (model size when it is larger than the frame). */
export function footprint(p: Placement): Rect {
  const size = CONFIG.furniture.models[p.type]?.fit === 'real' ? CONFIG.furniture.models[p.type]?.size : undefined;
  const f = size ? frameAt(p.frame.center, p.frame.front, Math.max(p.frame.w, size[0]), Math.max(p.frame.d, size[1])) : p.frame;
  return frameRect(f);
}

function tucked(a: FurnitureType, b: FurnitureType): boolean {
  return TUCKED.some(([s, t]) => (s === a && t.includes(b)) || (s === b && t.includes(a)));
}

export function auditFurniture(plan: PlanModel): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const floor = plan.furniturePlan.placements.filter((p) => !NOT_FLOOR.has(p.type) && p.elevation < 0.5);
  const rects = new Map(floor.map((p) => [p, footprint(p)]));
  const tol = CONFIG.furniture.audit.overlapArea;

  for (let i = 0; i < floor.length; i++) {
    for (let j = i + 1; j < floor.length; j++) {
      const a = floor[i];
      const b = floor[j];
      if (tucked(a.type, b.type)) continue;
      const ov = area(intersection([polyFromRect(rects.get(a)!)], [polyFromRect(rects.get(b)!)]));
      if (ov > tol) issues.push({ kind: 'overlap', a: label(a), b: label(b), detail: `${ov.toFixed(3)} m²` });
    }
  }
  const zones = doorZones(plan);
  for (const p of floor) {
    for (const z of zones) {
      const ov = zoneOverlap(rects.get(p)!, z);
      if (ov <= tol) continue;
      const what = z.kind === 'doorSwing' ? `in the swing of door ${z.opening.id}` : `in front of ${z.opening.kind} ${z.opening.id}`;
      issues.push({ kind: z.kind, a: label(p), b: z.opening.id, detail: `${ov.toFixed(3)} m² ${what}` });
    }
    const room = plan.rooms.find((x) => x.id === p.roomId);
    if (room) {
      const rr = rects.get(p)!;
      const m = 0.01;
      const corners = [
        { x: rr.x0 + m, y: rr.y0 + m },
        { x: rr.x1 - m, y: rr.y0 + m },
        { x: rr.x1 - m, y: rr.y1 - m },
        { x: rr.x0 + m, y: rr.y1 - m },
      ];
      if (!corners.every((c) => pointInPoly(c, room.poly))) issues.push({ kind: 'outside', a: label(p), detail: `footprint leaves ${room.name}` });
    }
  }
  return issues;
}
