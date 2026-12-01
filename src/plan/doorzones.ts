/**
 * Areas that furniture must keep clear: each door's swing (hinge + quarter circle) and a walking
 * zone on both sides of every doorway and open passage. Used by the furniture planner and the
 * placement audit, so both judge with the same shapes.
 */
import { CONFIG } from '../config';
import { arcPoints, intersection, type Poly, polyArea, polyFromRect, type Rect } from './geom';
import type { DoorOpening, Opening, PlanModel } from './model';

/** Door swing as a polygon, grown a little beyond the leaf. */
export function swingPoly(d: DoorOpening): Poly {
  // CCW from the start of the swept quarter to its end, whatever the swing direction.
  const a0 = d.sweep >= 0 ? d.closedAngle : d.closedAngle + d.sweep;
  return { outer: [d.hinge, ...arcPoints(d.hinge, d.width + 0.05, a0, a0 + Math.abs(d.sweep), 8)], holes: [] };
}

/** Walking zone on both sides of a doorway / passage (`depth` beyond each wall face). */
export function approachPoly(o: Opening, depth: number = CONFIG.furniture.audit.doorwayDepth): Poly {
  const g = o.gap;
  const p = (s: number, w: number) => ({ x: g.origin.x + g.u.x * s + g.v.x * w, y: g.origin.y + g.u.y * s + g.v.y * w });
  return { outer: [p(0, -depth), p(g.width, -depth), p(g.width, g.depth + depth), p(0, g.depth + depth)], holes: [] };
}

export interface DoorZone {
  kind: 'doorSwing' | 'doorway';
  opening: Opening;
  poly: Poly;
}

export function doorZones(plan: PlanModel): DoorZone[] {
  const zones: DoorZone[] = [];
  for (const o of plan.openings) {
    if (o.kind === 'door') zones.push({ kind: 'doorSwing', opening: o, poly: swingPoly(o) });
    if (o.kind !== 'window') zones.push({ kind: 'doorway', opening: o, poly: approachPoly(o) });
  }
  return zones;
}

/** Area (m²) of a rectangle inside a zone. */
export function zoneOverlap(r: Rect, z: DoorZone): number {
  return intersection([polyFromRect(r)], [z.poly]).reduce((s, p) => s + polyArea(p), 0);
}
