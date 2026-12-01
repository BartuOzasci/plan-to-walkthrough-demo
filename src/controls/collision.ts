/**
 * Capsule collision with three-mesh-bvh.
 * - One static BVH for the architecture: walls, window frames + glass, door linings, floors,
 *   ceiling, balcony curb / railing, slabs and the ground, plus invisible blockers outside
 *   exterior doors that have no landing in the model (the entrance).
 * - One small BVH per door leaf, transformed with its hinge every frame (closed and open
 *   doors both block; a swinging leaf is stopped by the player instead of passing through).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import type { Building } from '../build/building';
import { GeoBucket } from '../build/meshkit';
import type { Door } from '../build/openings';
import { CONFIG } from '../config';
import type { PlanModel } from '../plan/model';

const _seg = new THREE.Line3();
const _box = new THREE.Box3();
const _triPt = new THREE.Vector3();
const _capPt = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _up = new THREE.Vector3();
const _ray = new THREE.Ray();

/** Contact summary of one resolve pass. */
export interface Contact {
  /** Total push applied (m). */
  depth: number;
  /** Largest upward component of a contact normal (≈1 = standing on a floor). */
  maxUp: number;
  /** Smallest (most downward) component of a contact normal (≈−1 = head against a ceiling). */
  minUp: number;
}

/** Position-only, non-indexed copy of a geometry transformed by `matrix`. */
function positionsOnly(geo: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', geo.getAttribute('position').clone());
  if (geo.index) g.setIndex(geo.index.clone());
  g.applyMatrix4(matrix);
  return g.index ? g.toNonIndexed() : g;
}

export class Collider {
  readonly bvh: MeshBVH;
  private readonly inverse = new THREE.Matrix4();

  /** `object` supplies the local → world transform (null = geometry already in world space). */
  constructor(
    geometry: THREE.BufferGeometry,
    readonly object: THREE.Object3D | null,
  ) {
    this.bvh = new MeshBVH(geometry);
  }

  get triangleCount(): number {
    const g = this.bvh.geometry;
    return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  }

  private local(seg: THREE.Line3): THREE.Line3 {
    _seg.copy(seg);
    if (this.object) _seg.applyMatrix4(this.inverse.copy(this.object.matrixWorld).invert());
    return _seg;
  }

  /**
   * Visit triangles closer than `radius` to the segment; `push` decides whether to move the
   * (local) segment out of each one.
   */
  private sweep(seg: THREE.Line3, radius: number, push: boolean, out: Contact): void {
    const s = this.local(seg);
    _box.makeEmpty();
    _box.expandByPoint(s.start);
    _box.expandByPoint(s.end);
    _box.min.addScalar(-radius);
    _box.max.addScalar(radius);
    // World "up" in the collider's local frame (contact normals are measured against it).
    const upAxis = this.object ? _up.set(0, 1, 0).transformDirection(this.inverse) : null;
    this.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsBox(_box),
      intersectsTriangle: (tri) => {
        const d = tri.closestPointToSegment(s, _triPt, _capPt);
        if (d >= radius) return false;
        const depth = radius - d;
        if (d > 1e-6) _dir.subVectors(_capPt, _triPt).divideScalar(d);
        else {
          // Segment touches the triangle: push along the face normal, towards the capsule.
          tri.getNormal(_dir);
          s.getCenter(_mid);
          if (_dir.dot(_mid.sub(_triPt)) < 0) _dir.negate();
        }
        const up = upAxis ? _dir.dot(upAxis) : _dir.y;
        out.maxUp = Math.max(out.maxUp, up);
        out.minUp = Math.min(out.minUp, up);
        if (push) {
          s.start.addScaledVector(_dir, depth);
          s.end.addScaledVector(_dir, depth);
          out.depth += depth;
        } else out.depth = Math.max(out.depth, depth);
        return false;
      },
    });
    if (push && out.depth > 0) {
      if (this.object) s.applyMatrix4(this.object.matrixWorld);
      seg.copy(s);
    }
  }

  /** Push the capsule (world-space segment, modified in place) out of this collider. */
  resolve(seg: THREE.Line3, radius: number, out: Contact): void {
    this.sweep(seg, radius, true, out);
  }

  /** Deepest penetration of the capsule into this collider (0 = no contact). */
  penetration(seg: THREE.Line3, radius: number): number {
    const c: Contact = { depth: 0, maxUp: -1, minUp: 1 };
    this.sweep(seg, radius, false, c);
    return c.depth;
  }

  /** Distance to the first hit along a world ray, or null. */
  raycast(ray: THREE.Ray, far: number): number | null {
    _ray.copy(ray);
    if (this.object) _ray.applyMatrix4(this.inverse.copy(this.object.matrixWorld).invert());
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, far);
    return hit ? hit.distance : null;
  }
}

/** Invisible boxes outside exterior doors that lead to nothing modelled (no landing). */
function exteriorBlockers(plan: PlanModel): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const depth = CONFIG.player.exteriorBlockerDepth;
  for (const o of plan.openings) {
    if (o.kind !== 'door') continue;
    const outside = o.sides.find((s) => s.region.kind === 'outside');
    if (!outside) continue;
    const g = o.gap;
    const w: [number, number] = outside.sign === 1 ? [g.depth, g.depth + depth] : [-depth, 0];
    const b = new GeoBucket();
    b.obox(g.origin, g.u, g.v, [-0.2, g.width + 0.2], w, [-0.5, CONFIG.heights.ceiling]);
    out.push(positionsOnly(b.toGeometry(), new THREE.Matrix4()));
  }
  return out;
}

export class CollisionWorld {
  readonly static: Collider;
  readonly doors = new Map<Door, Collider>();

  constructor(building: Building, plan: PlanModel) {
    building.root.updateMatrixWorld(true);
    const parts = building.collisionMeshes().map((m) => positionsOnly(m.geometry, m.matrixWorld));
    parts.push(...exteriorBlockers(plan));
    // Furniture: simple boxes (rugs, curtains, art and pendants do not collide).
    parts.push(...building.furniture.colliders.map((g) => positionsOnly(g, new THREE.Matrix4())));
    const merged = mergeGeometries(parts, false);
    if (!merged) throw new Error('collision: could not merge the static collider geometry');
    this.static = new Collider(merged, null);

    for (const door of building.openings.doors) {
      const leafParts: THREE.BufferGeometry[] = [];
      door.leaf.updateMatrix();
      for (const child of door.leaf.children) {
        if (!(child instanceof THREE.Mesh)) continue;
        child.updateMatrix();
        const m = new THREE.Matrix4().multiplyMatrices(door.leaf.matrix, child.matrix);
        leafParts.push(positionsOnly(child.geometry, m));
      }
      const geo = mergeGeometries(leafParts, false);
      if (geo) this.doors.set(door, new Collider(geo, door.pivot));
    }
  }

  get triangleCount(): number {
    let n = this.static.triangleCount;
    for (const c of this.doors.values()) n += c.triangleCount;
    return n;
  }

  /**
   * Push the capsule out of everything (static, door leaves, static again so a door never
   * shoves the player into a wall). The segment is modified in place.
   */
  resolveCapsule(seg: THREE.Line3, radius: number): Contact {
    const c: Contact = { depth: 0, maxUp: -1, minUp: 1 };
    this.static.resolve(seg, radius, c);
    for (const d of this.doors.values()) d.resolve(seg, radius, c);
    this.static.resolve(seg, radius, c);
    return c;
  }

  /** Penetration of the capsule into one door leaf (used to stop a swinging leaf). */
  doorPenetration(door: Door, seg: THREE.Line3, radius: number): number {
    return this.doors.get(door)?.penetration(seg, radius) ?? 0;
  }

  raycastStatic(ray: THREE.Ray, far: number): number | null {
    return this.static.raycast(ray, far);
  }

  /** Nearest door leaf along the ray. */
  raycastDoors(ray: THREE.Ray, far: number): { door: Door; distance: number } | null {
    let best: { door: Door; distance: number } | null = null;
    for (const [door, c] of this.doors) {
      const d = c.raycast(ray, far);
      if (d !== null && (!best || d < best.distance)) best = { door, distance: d };
    }
    return best;
  }
}
