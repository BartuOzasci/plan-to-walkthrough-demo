/**
 * Building blocks for procedural furniture: beveled boxes, cylinders, lathes, tubes…
 * Factories add parts in the item's local frame (origin on the floor at the footprint centre,
 * +X along the width, +Z towards the front, +Y up). Parts are later merged per material.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MaterialKey } from '../../config';

export interface Part {
  geo: THREE.BufferGeometry;
  mat: MaterialKey;
  matrix: THREE.Matrix4;
  castShadow: boolean;
}

export interface OpenableSpec {
  label: string;
  /** Hinge point in the item's local frame. */
  hinge: THREE.Vector3;
  /** Signed opening angle about +Y (radians). */
  angle: number;
  /** Parts relative to the hinge point. */
  parts: Part[];
}

const geoCache = new Map<string, THREE.BufferGeometry>();
const k = (v: number): string => v.toFixed(4);

/** Cached rounded box (radius clamped to the smallest half-dimension). */
export function rbox(w: number, h: number, d: number, r = 0.004): THREE.BufferGeometry {
  const rr = Math.max(0, Math.min(r, Math.min(w, h, d) / 2 - 1e-4));
  const key = `rb:${k(w)}:${k(h)}:${k(d)}:${k(rr)}`;
  let g = geoCache.get(key);
  if (!g) {
    g = rr < 5e-4 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, rr);
    geoCache.set(key, g);
  }
  return g;
}

function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export interface Xform {
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  shadow?: boolean;
}

/** A list of parts with helper constructors. */
export class Kit {
  readonly parts: Part[] = [];
  readonly openables: OpenableSpec[] = [];
  /** Objects that cannot be merged (e.g. unique canvas textures), in local coordinates. */
  readonly custom: THREE.Object3D[] = [];

  add(geo: THREE.BufferGeometry, mat: MaterialKey, x = 0, y = 0, z = 0, t: Xform = {}): this {
    _p.set(x, y, z);
    _q.setFromEuler(_e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0, 'YXZ'));
    _s.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    this.parts.push({ geo, mat, matrix: _m.compose(_p, _q, _s).clone(), castShadow: t.shadow ?? true });
    return this;
  }

  /** Rounded box by its bounds. */
  box(mat: MaterialKey, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r = 0.004, t: Xform = {}): this {
    const w = Math.abs(x1 - x0);
    const h = Math.abs(y1 - y0);
    const d = Math.abs(z1 - z0);
    if (w < 1e-4 || h < 1e-4 || d < 1e-4) return this;
    return this.add(rbox(w, h, d, r), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, t);
  }

  /** Rounded box by centre and size. */
  boxC(mat: MaterialKey, w: number, h: number, d: number, x: number, y: number, z: number, r = 0.004, t: Xform = {}): this {
    return this.add(rbox(w, h, d, r), mat, x, y, z, t);
  }

  /** Vertical cylinder standing on y0. */
  cyl(mat: MaterialKey, rTop: number, rBottom: number, h: number, x: number, y0: number, z: number, seg = 20, t: Xform = {}): this {
    const g = cached(`cy:${k(rTop)}:${k(rBottom)}:${k(h)}:${seg}`, () => new THREE.CylinderGeometry(rTop, rBottom, h, seg));
    return this.add(g, mat, x, y0 + h / 2, z, t);
  }

  /** Cylinder centred at (x, y, z) with a rotation (for bars along x / z). */
  rod(mat: MaterialKey, r: number, length: number, x: number, y: number, z: number, t: Xform, seg = 14): this {
    const g = cached(`rod:${k(r)}:${k(length)}:${seg}`, () => new THREE.CylinderGeometry(r, r, length, seg));
    return this.add(g, mat, x, y, z, t);
  }

  /** Lathe from [radius, y] points, placed at (x, y, z). */
  lathe(mat: MaterialKey, pts: [number, number][], x: number, y: number, z: number, seg = 28, t: Xform = {}): this {
    const key = `la:${seg}:${pts.map(([a, b]) => `${k(a)},${k(b)}`).join(';')}`;
    const g = cached(
      key,
      () =>
        new THREE.LatheGeometry(
          pts.map(([a, b]) => new THREE.Vector2(a, b)),
          seg,
        ),
    );
    return this.add(g, mat, x, y, z, t);
  }

  sphere(mat: MaterialKey, r: number, x: number, y: number, z: number, t: Xform = {}, detail = 1): this {
    const g = cached(`sph:${k(r)}:${detail}`, () => new THREE.SphereGeometry(r, 8 + detail * 6, 6 + detail * 4));
    return this.add(g, mat, x, y, z, t);
  }

  torus(mat: MaterialKey, r: number, tube: number, x: number, y: number, z: number, t: Xform = {}, arc = Math.PI * 2): this {
    const g = cached(`to:${k(r)}:${k(tube)}:${k(arc)}`, () => new THREE.TorusGeometry(r, tube, 10, 40, arc));
    return this.add(g, mat, x, y, z, t);
  }

  /** Tube along a smooth curve through local points. */
  tube(mat: MaterialKey, pts: [number, number, number][], radius: number, t: Xform = {}): this {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    return this.add(new THREE.TubeGeometry(curve, 24, radius, 10, false), mat, 0, 0, 0, t);
  }

  /** Parts built by `fn` swing about `hinge` (local) by `angle` when opened. */
  openable(label: string, hinge: THREE.Vector3, angle: number, fn: (kit: Kit) => void): this {
    const sub = new Kit();
    fn(sub);
    this.openables.push({ label, hinge: hinge.clone(), angle, parts: sub.parts });
    return this;
  }
}

/** Small deterministic PRNG (mulberry32) for repeatable decor variation. */
export function rng(seed: number): () => number {
  let a = Math.floor(seed * 1e5) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BOOK_COLORS: MaterialKey[] = ['bookRed', 'bookBlue', 'bookGreen', 'bookCream'];

/** A small stack of books lying flat, centred at (x, y0, z). */
export function bookStack(kit: Kit, x: number, y0: number, z: number, count: number, seed: number, ry = 0): void {
  const r = rng(seed);
  let y = y0;
  for (let i = 0; i < count; i++) {
    const w = 0.17 + r() * 0.07;
    const d = 0.23 + r() * 0.06;
    const h = 0.025 + r() * 0.02;
    kit.boxC(BOOK_COLORS[Math.floor(r() * BOOK_COLORS.length)], w, h, d, x + (r() - 0.5) * 0.02, y + h / 2, z + (r() - 0.5) * 0.02, 0.002, { ry: ry + (r() - 0.5) * 0.3 });
    y += h;
  }
}

/** A row of upright books on a shelf, starting at x0 going +x. */
export function bookRow(kit: Kit, x0: number, x1: number, y0: number, z: number, seed: number): void {
  const r = rng(seed);
  let x = x0;
  while (x < x1 - 0.03) {
    const t = 0.02 + r() * 0.03;
    const h = 0.18 + r() * 0.08;
    const d = 0.14 + r() * 0.05;
    if (x + t > x1) break;
    kit.boxC(BOOK_COLORS[Math.floor(r() * BOOK_COLORS.length)], t, h, d, x + t / 2, y0 + h / 2, z, 0.002, { rz: r() < 0.12 ? 0.12 : 0 });
    x += t + 0.003;
  }
}

/** Table lamp: ceramic base, fabric shade, bulb. Returns the bulb height. */
export function tableLamp(kit: Kit, x: number, y0: number, z: number): number {
  kit.lathe(
    'ceramic',
    [
      [0, 0],
      [0.07, 0],
      [0.085, 0.06],
      [0.06, 0.2],
      [0.02, 0.24],
      [0.012, 0.3],
      [0, 0.3],
    ],
    x,
    y0,
    z,
    24,
  );
  kit.lathe(
    'lampShade',
    [
      [0.13, 0],
      [0.1, 0.18],
    ],
    x,
    y0 + 0.24,
    z,
    28,
    { shadow: false },
  );
  kit.sphere('bulb', 0.03, x, y0 + 0.31, z, { shadow: false });
  return y0 + 0.31;
}

/** Potted plant. `kind` 0 = fiddle-leaf tree, 1 = bushy. */
export function pottedPlant(kit: Kit, x: number, z: number, height: number, seed: number, kind: number, pot: MaterialKey = 'terracotta', potR = 0.17): void {
  const r = rng(seed);
  const ph = potR * 1.6;
  kit.lathe(
    pot,
    [
      [0, 0],
      [potR * 0.75, 0],
      [potR, ph * 0.95],
      [potR * 1.05, ph],
      [potR * 0.92, ph],
      [0, ph * 0.94],
    ],
    x,
    0,
    z,
    28,
  );
  kit.cyl('soil', potR * 0.92, potR * 0.92, 0.01, x, ph * 0.9, z, 20, { shadow: false });
  if (kind === 0) {
    const top = height;
    kit.cyl('trunk', 0.012, 0.018, top * 0.62, x, ph * 0.9, z, 8);
    const leaves = 22;
    for (let i = 0; i < leaves; i++) {
      const a = r() * Math.PI * 2;
      const hy = ph + (top - ph) * (0.35 + 0.65 * (i / leaves));
      const rad = 0.08 + r() * 0.18 * (1 - i / leaves / 1.6);
      kit.sphere(
        r() < 0.5 ? 'leaf' : 'leafLight',
        0.09,
        x + Math.cos(a) * rad,
        hy,
        z + Math.sin(a) * rad,
        { sx: 0.75, sy: 0.16, sz: 1.15, ry: -a, rx: 0.5 - r() * 0.9, rz: r() * 0.4 },
        1,
      );
    }
  } else {
    const blobs = 9;
    for (let i = 0; i < blobs; i++) {
      const a = (i / blobs) * Math.PI * 2 + r();
      const rad = i === 0 ? 0 : 0.08 + r() * 0.1;
      const s = 0.12 + r() * 0.08;
      kit.sphere(i % 2 ? 'leaf' : 'leafLight', s, x + Math.cos(a) * rad, ph + s * 0.7 + r() * (height - ph - s) * 0.6, z + Math.sin(a) * rad, { sy: 0.85 }, 1);
    }
  }
}
