/**
 * Teleport targets: a free standing spot in a room (no wall, furniture or door leaf inside the
 * capsule), as close as possible to the room's DXF label, facing into the room.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { distToRing, pointInPoly, type Vec2 } from '../plan/geom';
import type { Room } from '../plan/model';
import type { CollisionWorld } from './collision';

export interface TeleportSpot {
  /** Feet position (world). */
  position: THREE.Vector3;
  /** Horizontal view direction (world). */
  facing: THREE.Vector3;
}

const _seg = new THREE.Line3();

function free(world: CollisionWorld, p: Vec2): boolean {
  const P = CONFIG.player;
  const r = P.radius + CONFIG.teleport.clearance;
  // The grown capsule must clear the floor itself.
  _seg.start.set(p.x, r + 0.03, -p.y);
  _seg.end.set(p.x, P.height - P.radius, -p.y);
  if (world.static.penetration(_seg, r) > 0) return false;
  for (const c of world.doors.values()) if (c.penetration(_seg, r) > 0) return false;
  return true;
}

export function findTeleportSpot(room: Room, world: CollisionWorld): TeleportSpot | null {
  const T = CONFIG.teleport;
  const P = CONFIG.player;
  const origin = room.labelPos;
  const cands: Vec2[] = [];
  const n = Math.ceil(T.maxSearch / T.step);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const p = { x: origin.x + i * T.step, y: origin.y + j * T.step };
      if (Math.hypot(i, j) * T.step > T.maxSearch) continue;
      cands.push(p);
    }
  cands.sort((a, b) => Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y));
  const spot = cands.find((p) => pointInPoly(p, room.poly) && distToRing(p, room.poly.outer) > P.radius + T.clearance && free(world, p));
  if (!spot) return null;

  // Face the far side of the room (along its longer extent from here).
  const b = room.bbox;
  const c = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  let d = { x: c.x - spot.x, y: c.y - spot.y };
  if (Math.hypot(d.x, d.y) < 0.6) {
    const wide = b.x1 - b.x0 >= b.y1 - b.y0;
    d = wide ? { x: spot.x < c.x ? 1 : -1, y: 0 } : { x: 0, y: spot.y < c.y ? 1 : -1 };
  }
  return {
    position: new THREE.Vector3(spot.x, 0, -spot.y),
    facing: new THREE.Vector3(d.x, 0, -d.y).normalize(),
  };
}
