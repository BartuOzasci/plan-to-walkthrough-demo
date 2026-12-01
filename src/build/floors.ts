/**
 * Floors per room zone (oak parquet / porcelain tile / outdoor deck), thresholds under doors and
 * passages, and baseboards along every room-facing wall face (bathroom and balcony excluded).
 */
import type * as THREE from 'three';
import { CONFIG, type MaterialKey } from '../config';
import { type BoundaryEdge, cross, dist, ensureCCW, ensureCW, normalize, perpRight, type Ring, scale, sub, type Vec2 } from '../plan/geom';
import type { PlanModel } from '../plan/model';
import type { MaterialLibrary } from './materials';
import { MeshBuilder } from './meshkit';
import type { FaceSegment, Walls } from './walls';

export function buildFloors(plan: PlanModel, walls: Walls, materials: MaterialLibrary): THREE.Group {
  const mb = new MeshBuilder();
  const drop = CONFIG.balcony.floorDrop;

  for (const room of plan.rooms) {
    const z = room.exterior ? -drop : 0;
    for (const zone of room.zones) for (const p of zone.polys) mb.get(zone.floor).hpoly(p, z, true);
  }
  // Thresholds: stone under doors, the adjoining floor under open passages.
  for (const o of plan.openings) {
    if (o.kind === 'window') continue;
    let key: MaterialKey = 'threshold';
    if (o.kind === 'passage') {
      const ids = o.sides.map((s) => (s.region.kind === 'room' ? s.region.roomId : null));
      const room = plan.rooms.find((r) => ids.includes(r.id));
      key = room?.zones[0]?.floor ?? 'oakParquet';
    }
    mb.get(key).hring(o.gap.ring, 0, true);
  }
  buildBaseboards(walls, mb);

  const group = mb.build(materials, 'floors', { castShadow: false, receiveShadow: true, clipped: false });
  // Baseboards cast small contact shadows.
  for (const m of group.children) if (m.name.endsWith(':baseboard')) m.castShadow = true;
  return group;
}

interface Seg extends FaceSegment {
  t: Vec2;
  eligible: boolean;
}

/** Edges of a ring in order, with the outward normal on the right (solid on the left). */
function ringEdges(ring: Ring): BoundaryEdge[] {
  const out: BoundaryEdge[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const l = dist(a, b);
    if (l < 1e-6) continue;
    const t = scale(sub(b, a), 1 / l);
    out.push({ a, b, t, n: perpRight(t), length: l, poly: 0 });
  }
  return out;
}

function buildBaseboards(walls: Walls, mb: MeshBuilder): void {
  const B = CONFIG.baseboard;
  const D = CONFIG.doors;
  const band0 = walls.bands[0];
  const bucket = mb.get('baseboard');
  const trimAtDoor = Math.max(0, D.casingWidth - D.liningThickness);

  for (const poly of band0.footprint) {
    for (const ring of [ensureCCW(poly.outer), ...poly.holes.map(ensureCW)]) {
      const segs: Seg[] = [];
      for (const e of ringEdges(ring)) {
        for (const s of walls.classifier.segments(e, band0.z1)) {
          const room = walls.classifier.room(s.region);
          const eligible = !s.opening && !!room && !room.exterior && !B.skipRoomTypes.includes(room.type);
          segs.push({ ...s, t: normalize(sub(s.b, s.a)), eligible });
        }
      }
      const n = segs.length;
      for (let i = 0; i < n; i++) {
        const s = segs[i];
        if (!s.eligible) continue;
        const prev = segs[(i - 1 + n) % n];
        const next = segs[(i + 1) % n];
        let start = 0;
        let end = dist(s.a, s.b);
        // Corners into another run: extend at outside (convex) corners, shorten at inside ones,
        // so the corner square is covered exactly once (no gap, no z-fighting).
        const turn = cross(s.t, next.t);
        if (next.eligible && turn > 1e-9) end += B.thickness;
        if (next.eligible && turn < -1e-9) end -= B.thickness;
        // Butt against the door casings.
        if (prev.opening?.kind === 'door') start += trimAtDoor;
        if (next.opening?.kind === 'door') end -= trimAtDoor;
        if (end - start < 0.01) continue;
        bucket.obox(s.a, s.t, s.n, [start, end], [0, B.thickness], [0, B.height], { wl: false, bottom: false });
      }
    }
  }
}
