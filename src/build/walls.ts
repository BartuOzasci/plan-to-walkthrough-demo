/**
 * Walls as a banded 2.5D solid. The height is split at every sill / head / finish level; in each
 * band the footprint is walls ∪ columns ∪ the opening fills active in that band (wall below a
 * sill, above a head or a door lintel). Every exposed face is classified by what it faces:
 * a room (that room's finish band), the outside / balcony (facade), or an opening reveal (split
 * at the glass / hinge plane between the two sides). The result is watertight, has no hidden
 * faces and needs no CSG.
 */
import * as THREE from 'three';
import { CONFIG, type MaterialKey } from '../config';
import {
  add,
  boundaryEdges,
  clipHalfPlane,
  difference,
  dot,
  lerp,
  pointInPoly,
  pointInRing,
  polyFromRing,
  ringCentroid,
  scale,
  sub,
  union,
  type BoundaryEdge,
  type Poly,
  type Vec2,
} from '../plan/geom';
import type { Opening, PlanModel, RegionRef, Room } from '../plan/model';
import type { MaterialLibrary } from './materials';
import { GeoBucket, MeshBuilder } from './meshkit';

export interface WallBand {
  z0: number;
  z1: number;
  footprint: Poly[];
}

export interface FaceSegment {
  a: Vec2;
  b: Vec2;
  n: Vec2;
  region: RegionRef | null;
  /** The opening whose reveal this face is (jambs). */
  opening: Opening | null;
  key: MaterialKey;
}

const EPS = 1e-6;
const PROBE = 0.02;

/** Answers "what does this point face?" for wall-surface classification. */
export class SurfaceClassifier {
  constructor(private readonly plan: PlanModel) {}

  openingAt(p: Vec2): Opening | undefined {
    return this.plan.openings.find((o) => pointInRing(p, o.gap.ring));
  }

  roomAt(p: Vec2): Room | undefined {
    return this.plan.rooms.find((r) => !r.exterior && pointInPoly(p, r.poly)) ?? this.plan.rooms.find((r) => r.exterior && pointInPoly(p, r.poly));
  }

  regionAt(p: Vec2): RegionRef {
    const r = this.roomAt(p);
    return r ? { kind: 'room', roomId: r.id } : { kind: 'outside' };
  }

  room(region: RegionRef | null): Room | undefined {
    return region && region.kind === 'room' ? this.plan.rooms.find((r) => r.id === region.roomId) : undefined;
  }

  /** Finish of a region for the height band that ends at `zTop`. */
  finishKey(region: RegionRef | null, zTop: number): MaterialKey {
    const room = this.room(region);
    if (!region || region.kind === 'outside' || !room || room.exterior) return 'facade';
    const band = room.wallFinish.find((b) => b.upTo >= zTop - EPS) ?? room.wallFinish[room.wallFinish.length - 1];
    return band.material;
  }

  /** Which side of an opening a point lies on (by the reveal split depth). */
  sideRegion(o: Opening, p: Vec2): RegionRef {
    const w = dot(sub(p, o.gap.origin), o.gap.v);
    return (w < o.splitDepth ? o.sides[0] : o.sides[1]).region;
  }

  /**
   * Split a boundary edge into segments that face one region each, for the band z0..z1.
   */
  segments(e: BoundaryEdge, zTop: number): FaceSegment[] {
    const probe = (p: Vec2): Vec2 => add(p, scale(e.n, PROBE));
    const opening = this.openingAt(probe(lerp(e.a, e.b, 0.5)));
    if (opening) {
      // Reveal (jamb): split exactly where the two sides meet.
      const g = opening.gap;
      const wa = dot(sub(e.a, g.origin), g.v);
      const wb = dot(sub(e.b, g.origin), g.v);
      const out: FaceSegment[] = [];
      const pieces: [Vec2, Vec2][] = [];
      if (Math.abs(wb - wa) > EPS) {
        const t = (opening.splitDepth - wa) / (wb - wa);
        if (t > 1e-4 && t < 1 - 1e-4) {
          const m = lerp(e.a, e.b, t);
          pieces.push([e.a, m], [m, e.b]);
        } else pieces.push([e.a, e.b]);
      } else pieces.push([e.a, e.b]);
      for (const [a, b] of pieces) {
        const region = this.sideRegion(opening, lerp(a, b, 0.5));
        out.push({ a, b, n: e.n, region, opening, key: this.finishKey(region, zTop) });
      }
      return out;
    }
    // Ordinary face: sample along the edge, merge runs, refine transitions by bisection.
    const n = Math.max(2, Math.ceil(e.length / 0.1));
    const keyAt = (t: number): string => {
      const r = this.regionAt(probe(lerp(e.a, e.b, t)));
      return r.kind === 'room' ? r.roomId : 'outside';
    };
    const ts: number[] = [];
    for (let i = 0; i < n; i++) ts.push((i + 0.5) / n);
    const keys = ts.map(keyAt);
    const cuts: number[] = [0];
    for (let i = 1; i < n; i++) {
      if (keys[i] === keys[i - 1]) continue;
      let lo = ts[i - 1];
      let hi = ts[i];
      for (let k = 0; k < 14; k++) {
        const m = (lo + hi) / 2;
        if (keyAt(m) === keys[i - 1]) lo = m;
        else hi = m;
      }
      cuts.push((lo + hi) / 2);
    }
    cuts.push(1);
    const out: FaceSegment[] = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = lerp(e.a, e.b, cuts[i]);
      const b = lerp(e.a, e.b, cuts[i + 1]);
      const region = this.regionAt(probe(lerp(a, b, 0.5)));
      out.push({ a, b, n: e.n, region, opening: null, key: this.finishKey(region, zTop) });
    }
    return out;
  }
}

/** Height levels and per-band footprints. */
export function computeBands(plan: PlanModel): WallBand[] {
  const H = CONFIG.heights.ceiling;
  const levels = new Set<number>([0, H]);
  const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;
  for (const o of plan.openings) for (const f of o.fills) for (const z of [f.z0, f.z1]) if (z > 0 && z < H) levels.add(r6(z));
  for (const room of plan.rooms) for (const b of room.wallFinish) if (b.upTo > 0 && b.upTo < H) levels.add(r6(b.upTo));
  const zs = [...levels].sort((a, b) => a - b);
  const bands: WallBand[] = [];
  for (let i = 0; i < zs.length - 1; i++) {
    const z0 = zs[i];
    const z1 = zs[i + 1];
    const fills = plan.openings.filter((o) => o.fills.some((f) => f.z0 <= z0 + EPS && f.z1 >= z1 - EPS)).map((o) => polyFromRing(o.gap.ring));
    bands.push({ z0, z1, footprint: union([...plan.solids, ...fills]) });
  }
  return bands;
}

export class Walls {
  readonly group = new THREE.Group();
  readonly capGroup = new THREE.Group();
  readonly bands: WallBand[];
  readonly classifier: SurfaceClassifier;
  private capMesh: THREE.Mesh | null = null;

  constructor(
    plan: PlanModel,
    private readonly materials: MaterialLibrary,
  ) {
    this.group.name = 'walls';
    this.capGroup.name = 'wall-caps';
    this.classifier = new SurfaceClassifier(plan);
    this.bands = computeBands(plan);
    const mb = new MeshBuilder();
    this.emitVertical(mb);
    this.emitHorizontal(mb);
    this.group.add(mb.build(materials, 'walls', { castShadow: true, receiveShadow: true, clipped: true }));
  }

  private emitVertical(mb: MeshBuilder): void {
    for (const band of this.bands) {
      for (const e of boundaryEdges(band.footprint)) {
        for (const s of this.classifier.segments(e, band.z1)) mb.get(s.key).quad(s.a, s.b, band.z0, band.z1, s.n);
      }
    }
  }

  /** Sill tops, lintel / head soffits: where the footprint changes between two bands. */
  private emitHorizontal(mb: MeshBuilder): void {
    for (let i = 1; i < this.bands.length; i++) {
      const below = this.bands[i - 1];
      const above = this.bands[i];
      const z = below.z1;
      this.emitLevel(mb, difference(below.footprint, above.footprint), z, true, below);
      this.emitLevel(mb, difference(above.footprint, below.footprint), z, false, above);
    }
  }

  private emitLevel(mb: MeshBuilder, polys: Poly[], z: number, up: boolean, band: WallBand): void {
    for (const p of polys) {
      const c = ringCentroid(p.outer);
      const o = this.classifier.openingAt(c);
      if (!o) {
        mb.get('reveal').hpoly(p, z, up);
        continue;
      }
      const g = o.gap;
      const splitPt = add(g.origin, scale(g.v, o.splitDepth));
      const parts: [Poly[], RegionRef][] = [
        [clipHalfPlane([p], splitPt, scale(g.v, -1)), o.sides[0].region],
        [clipHalfPlane([p], splitPt, g.v), o.sides[1].region],
      ];
      for (const [pieces, region] of parts) {
        const key = this.classifier.finishKey(region, band.z1);
        for (const piece of pieces) mb.get(key).hpoly(piece, z, up);
      }
    }
  }

  /** Footprint of the band that contains height z. */
  footprintAt(z: number): Poly[] {
    const b = this.bands.find((x) => z >= x.z0 - EPS && z < x.z1 - EPS) ?? this.bands[this.bands.length - 1];
    return b.footprint;
  }

  /** Show the poché section at the cut height (dollhouse) or remove it (null). */
  setCut(height: number | null): void {
    if (this.capMesh) {
      this.capGroup.remove(this.capMesh);
      this.capMesh.geometry.dispose();
      this.capMesh = null;
    }
    if (height === null) return;
    const z = Math.min(height, CONFIG.heights.ceiling - 0.005);
    const bucket = new GeoBucket();
    for (const p of this.footprintAt(z)) bucket.hpoly(p, z + 0.0015, true);
    this.capMesh = new THREE.Mesh(bucket.toGeometry(), this.materials.get('poche', false));
    this.capMesh.name = 'wall-cap';
    this.capMesh.receiveShadow = true;
    this.capGroup.add(this.capMesh);
  }
}
