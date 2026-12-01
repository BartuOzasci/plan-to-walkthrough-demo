/**
 * Geometry accumulation in plan space. Inputs are plan (DXF) coordinates (x, y) plus a height z;
 * output BufferGeometries are in three.js world space: (x, y, z)_plan → (x, z, −y)_world.
 * Static geometry is merged per material key (one draw call per material).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MaterialKey } from '../config';
import { cross, dot, length, normalize, type Poly, perpRight, type Ring, ringArea, scale, sub, type Vec2 } from '../plan/geom';
import type { MaterialLibrary } from './materials';

/** Plan point + height → world vector. */
export const world = (p: Vec2, z = 0): THREE.Vector3 => new THREE.Vector3(p.x, z, -p.y);
/** Plan angle (CCW from +x) → three.js yaw about +Y. Rotating +X by this yaw points along the plan angle. */
export const yawOf = (planAngle: number): number => planAngle;

export class GeoBucket {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    // plan → world
    this.positions.push(x, z, -y);
    this.normals.push(nx, nz, -ny);
    this.uvs.push(u, v);
    return this.vertexCount - 1;
  }

  /**
   * Vertical quad along a→b from z0 to z1, front side facing the plan normal `n`.
   * UVs: u = metres along the wall (continuous along collinear walls), v = height.
   */
  quad(a: Vec2, b: Vec2, z0: number, z1: number, n: Vec2): void {
    if (z1 - z0 < 1e-6) return;
    let p = a;
    let q = b;
    if (dot(perpRight(sub(q, p)), n) < 0) [p, q] = [q, p];
    const len = length(sub(q, p));
    if (len < 1e-6) return;
    const t = scale(sub(q, p), 1 / len);
    const nn = normalize(n);
    const u0 = dot(p, t);
    const u1 = u0 + len;
    const i0 = this.vert(p.x, p.y, z0, nn.x, nn.y, 0, u0, z0);
    const i1 = this.vert(q.x, q.y, z0, nn.x, nn.y, 0, u1, z0);
    const i2 = this.vert(q.x, q.y, z1, nn.x, nn.y, 0, u1, z1);
    const i3 = this.vert(p.x, p.y, z1, nn.x, nn.y, 0, u0, z1);
    this.indices.push(i0, i1, i2, i0, i2, i3);
  }

  /** Horizontal polygon (with holes) at height z, facing up or down. UVs = plan x, y. */
  hpoly(poly: Poly, z: number, up: boolean): void {
    const outer = poly.outer;
    if (outer.length < 3) return;
    const contour = outer.map((p) => new THREE.Vector2(p.x, p.y));
    const holes = poly.holes.filter((h) => h.length >= 3).map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)));
    const tris = THREE.ShapeUtils.triangulateShape(contour, holes);
    const all = [...contour, ...holes.flat()];
    const base = this.vertexCount;
    const nz = up ? 1 : -1;
    for (const p of all) this.vert(p.x, p.y, z, 0, 0, nz, p.x, p.y);
    for (const [i, j, k] of tris) {
      const a = all[i];
      const b = all[j];
      const c = all[k];
      const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
      if (ccw === up) this.indices.push(base + i, base + j, base + k);
      else this.indices.push(base + i, base + k, base + j);
    }
  }

  /** Simple ring helper. */
  hring(ring: Ring, z: number, up: boolean): void {
    this.hpoly({ outer: ring, holes: [] }, z, up);
  }

  /**
   * Oriented box: corners origin + s·u + w·v (plan), heights z0..z1.
   * `faces` limits which faces are emitted.
   */
  obox(
    origin: Vec2,
    u: Vec2,
    v: Vec2,
    s: [number, number],
    w: [number, number],
    z: [number, number],
    faces: { su?: boolean; sl?: boolean; wu?: boolean; wl?: boolean; top?: boolean; bottom?: boolean } = {},
  ): void {
    const F = { su: true, sl: true, wu: true, wl: true, top: true, bottom: true, ...faces };
    const [s0, s1] = s[0] <= s[1] ? s : [s[1], s[0]];
    const [w0, w1] = w[0] <= w[1] ? w : [w[1], w[0]];
    const [z0, z1] = z;
    if (s1 - s0 < 1e-6 || w1 - w0 < 1e-6 || z1 - z0 < 1e-6) return;
    const P = (ss: number, ww: number): Vec2 => ({ x: origin.x + u.x * ss + v.x * ww, y: origin.y + u.y * ss + v.y * ww });
    const c00 = P(s0, w0);
    const c10 = P(s1, w0);
    const c11 = P(s1, w1);
    const c01 = P(s0, w1);
    if (F.wl) this.quad(c00, c10, z0, z1, scale(v, -1));
    if (F.wu) this.quad(c01, c11, z0, z1, v);
    if (F.sl) this.quad(c00, c01, z0, z1, scale(u, -1));
    if (F.su) this.quad(c10, c11, z0, z1, u);
    const ring = cross(u, v) > 0 ? [c00, c10, c11, c01] : [c00, c01, c11, c10];
    if (F.top) this.hring(ring, z1, true);
    if (F.bottom) this.hring(ring, z0, false);
  }

  /** Vertical prism of a ring (sides + optional caps). */
  prism(ring: Ring, z0: number, z1: number, caps: { top?: boolean; bottom?: boolean } = { top: true, bottom: true }): void {
    const r = ringArea(ring) > 0 ? ring : [...ring].reverse();
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      this.quad(a, b, z0, z1, perpRight(sub(b, a)));
    }
    if (caps.top) this.hring(r, z1, true);
    if (caps.bottom) this.hring(r, z0, false);
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.indices);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** One bucket per material; `build()` returns one mesh per non-empty bucket. */
export class MeshBuilder {
  private readonly buckets = new Map<MaterialKey, GeoBucket>();

  get(key: MaterialKey): GeoBucket {
    let b = this.buckets.get(key);
    if (!b) {
      b = new GeoBucket();
      this.buckets.set(key, b);
    }
    return b;
  }

  build(materials: MaterialLibrary, name: string, opts: { castShadow?: boolean; receiveShadow?: boolean; clipped?: boolean } = {}): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [key, bucket] of this.buckets) {
      if (!bucket.indices.length) continue;
      const mesh = new THREE.Mesh(bucket.toGeometry(), materials.get(key, opts.clipped ?? true));
      mesh.name = `${name}:${key}`;
      const transparent = materials.isTransmissive(key);
      mesh.castShadow = !transparent && (opts.castShadow ?? true);
      mesh.receiveShadow = opts.receiveShadow ?? true;
      group.add(mesh);
    }
    return group;
  }
}

/**
 * Merge a group's direct mesh children per material and shadow flags (child transforms baked
 * into the geometry): fewer draw calls for door leaves and furniture doors. Returns the merged
 * meshes (other children are left alone).
 */
export function mergeChildren(group: THREE.Object3D): THREE.Mesh[] {
  const buckets = new Map<string, { material: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[]; name: string }>();
  for (const c of [...group.children]) {
    if (!(c instanceof THREE.Mesh) || c instanceof THREE.InstancedMesh || Array.isArray(c.material)) continue;
    c.updateMatrix();
    const src = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.getAttribute('position'));
    if (src.getAttribute('normal')) g.setAttribute('normal', src.getAttribute('normal'));
    else g.computeVertexNormals();
    g.setAttribute('uv', src.getAttribute('uv') ?? new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    g.applyMatrix4(c.matrix);
    const material = c.material as THREE.Material;
    const key = `${material.uuid}|${c.castShadow}|${c.receiveShadow}`;
    const b = buckets.get(key) ?? { material, cast: c.castShadow, receive: c.receiveShadow, geos: [], name: c.name || material.name };
    b.geos.push(g);
    buckets.set(key, b);
    group.remove(c);
  }
  const out: THREE.Mesh[] = [];
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, b.material);
    m.name = `merged:${b.name}`;
    m.castShadow = b.cast;
    m.receiveShadow = b.receive;
    group.add(m);
    out.push(m);
  }
  return out;
}
