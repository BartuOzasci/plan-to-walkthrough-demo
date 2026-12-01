/**
 * 2D geometry kit in plan (DXF) coordinates. Pure TypeScript, no three.js, so the whole
 * DXF → plan pipeline also runs under Node (`npm run validate`).
 */

import type { MultiPolygon as PcMulti, Polygon as PcPolygon, Ring as PcRing } from 'polygon-clipping';
import polygonClipping from 'polygon-clipping';

export interface Vec2 {
  x: number;
  y: number;
}
/** Implicitly closed ring, no repeated closing point. */
export type Ring = Vec2[];
export interface Poly {
  outer: Ring;
  holes: Ring[];
}
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const EPS = 1e-9;

export const v2 = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const length = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const mid = (a: Vec2, b: Vec2): Vec2 => lerp(a, b, 0.5);
export const normalize = (a: Vec2): Vec2 => {
  const l = length(a);
  return l < EPS ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};
/** Right-hand perpendicular: for a CCW outer ring (or CW hole) this points out of the solid. */
export const perpRight = (t: Vec2): Vec2 => ({ x: t.y, y: -t.x });
export const perpLeft = (t: Vec2): Vec2 => ({ x: -t.y, y: t.x });
export const fromAngle = (a: number): Vec2 => ({ x: Math.cos(a), y: Math.sin(a) });
export const angleOf = (a: Vec2): number => Math.atan2(a.y, a.x);
export const round = (v: number, d = 3): number => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};
export const fmt = (v: number, d = 2): string => (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d);
export const fmtPt = (p: Vec2, d = 2): string => `${fmt(p.x, d)},${fmt(p.y, d)}`;

/** Normalise an angle to (−π, π]. */
export function wrapAngle(a: number): number {
  let r = a % (2 * Math.PI);
  if (r <= -Math.PI) r += 2 * Math.PI;
  if (r > Math.PI) r -= 2 * Math.PI;
  return r;
}
export function angleDiff(a: number, b: number): number {
  return Math.abs(wrapAngle(a - b));
}

// ---------------------------------------------------------------------------------------------
// Rings & polygons
// ---------------------------------------------------------------------------------------------

/** Signed area (CCW positive). */
export function ringArea(r: Ring): number {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i];
    const q = r[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}
export function polyArea(p: Poly): number {
  return Math.abs(ringArea(p.outer)) - p.holes.reduce((s, h) => s + Math.abs(ringArea(h)), 0);
}
export function polysArea(ps: Poly[]): number {
  return ps.reduce((s, p) => s + polyArea(p), 0);
}
export function ringCentroid(r: Ring): Vec2 {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i];
    const q = r[(i + 1) % n];
    const f = p.x * q.y - q.x * p.y;
    a += f;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < EPS) {
    const b = ringBBox(r);
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}
export const isCCW = (r: Ring): boolean => ringArea(r) > 0;
export const ensureCCW = (r: Ring): Ring => (isCCW(r) ? r : [...r].reverse());
export const ensureCW = (r: Ring): Ring => (isCCW(r) ? [...r].reverse() : r);

/**
 * Remove the repeated closing vertex, consecutive duplicates and collinear vertices.
 */
export function cleanRing(r: Ring, eps = 1e-6): Ring {
  const pts: Ring = [];
  for (const p of r) {
    const last = pts[pts.length - 1];
    if (!last || dist(last, p) > eps) pts.push(p);
  }
  while (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= eps) pts.pop();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      const ab = sub(b, a);
      const bc = sub(c, b);
      if (Math.abs(cross(ab, bc)) <= eps * Math.max(1, length(ab) + length(bc)) && dot(ab, bc) > 0) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

export function pointInRing(p: Vec2, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i];
    const b = r[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function pointInPoly(p: Vec2, poly: Poly): boolean {
  return pointInRing(p, poly.outer) && !poly.holes.some((h) => pointInRing(p, h));
}

export function distPointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 < EPS ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, lerp(a, b, t));
}

/** Distance from p to the ring boundary. */
export function distToRing(p: Vec2, r: Ring): number {
  let best = Infinity;
  for (let i = 0; i < r.length; i++) best = Math.min(best, distPointSegment(p, r[i], r[(i + 1) % r.length]));
  return best;
}

// ---------------------------------------------------------------------------------------------
// Rectangles
// ---------------------------------------------------------------------------------------------

export function ringBBox(r: readonly Vec2[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of r) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}
export function unionRect(a: Rect, b: Rect): Rect {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}
export const rectW = (r: Rect): number => r.x1 - r.x0;
export const rectH = (r: Rect): number => r.y1 - r.y0;
export const rectArea = (r: Rect): number => Math.max(0, rectW(r)) * Math.max(0, rectH(r));
export const rectCenter = (r: Rect): Vec2 => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
export function rectIntersection(a: Rect, b: Rect): Rect {
  return { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
}
export function rectIoU(a: Rect, b: Rect): number {
  const i = rectIntersection(a, b);
  const ia = rectW(i) > 0 && rectH(i) > 0 ? rectArea(i) : 0;
  const u = rectArea(a) + rectArea(b) - ia;
  return u <= EPS ? 0 : ia / u;
}
export function rectToRing(r: Rect): Ring {
  return [v2(r.x0, r.y0), v2(r.x1, r.y0), v2(r.x1, r.y1), v2(r.x0, r.y1)];
}
export function expandRect(r: Rect, d: number): Rect {
  return { x0: r.x0 - d, y0: r.y0 - d, x1: r.x1 + d, y1: r.y1 + d };
}
export const fmtRect = (r: Rect, d = 2): string => `${fmt(r.x0, d)},${fmt(r.y0, d)} → ${fmt(r.x1, d)},${fmt(r.y1, d)}`;

/** True when the ring is an axis-aligned rectangle (after cleaning). */
export function isAxisRect(r: Ring, eps = 1e-4): boolean {
  if (r.length !== 4) return false;
  const b = ringBBox(r);
  return r.every((p) => (Math.abs(p.x - b.x0) < eps || Math.abs(p.x - b.x1) < eps) && (Math.abs(p.y - b.y0) < eps || Math.abs(p.y - b.y1) < eps));
}

// ---------------------------------------------------------------------------------------------
// Curves
// ---------------------------------------------------------------------------------------------

/**
 * Points of a polyline segment with a DXF bulge (tan(θ/4), + = CCW), excluding p0, including p1.
 */
export function bulgePoints(p0: Vec2, p1: Vec2, bulge: number, segmentsPerQuarter: number): Vec2[] {
  if (Math.abs(bulge) < 1e-9) return [p1];
  const theta = 4 * Math.atan(bulge); // signed included angle
  const chord = dist(p0, p1);
  const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const m = mid(p0, p1);
  const dir = normalize(sub(p1, p0));
  // Centre lies on the left of p0→p1 for CCW (positive) bulges below 180°; cos() turns
  // negative for larger arcs, which moves the centre to the other side automatically.
  const h = radius * Math.cos(Math.abs(theta) / 2);
  const left = perpLeft(dir);
  const centre = add(m, scale(left, Math.sign(theta) * h));
  const a0 = angleOf(sub(p0, centre));
  const n = Math.max(1, Math.ceil((Math.abs(theta) / (Math.PI / 2)) * segmentsPerQuarter));
  const out: Vec2[] = [];
  for (let i = 1; i <= n; i++) {
    const a = a0 + (theta * i) / n;
    out.push(i === n ? p1 : add(centre, scale(fromAngle(a), radius)));
  }
  return out;
}

/** Points along an arc (CCW from a0 to a1), inclusive. */
export function arcPoints(c: Vec2, r: number, a0: number, a1: number, segmentsPerQuarter: number): Vec2[] {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const n = Math.max(2, Math.ceil((sweep / (Math.PI / 2)) * segmentsPerQuarter));
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) out.push(add(c, scale(fromAngle(a0 + (sweep * i) / n), r)));
  return out;
}

/** Points along an ellipse between parameters t0 → t1 (CCW). */
export function ellipsePoints(c: Vec2, major: Vec2, ratio: number, t0: number, t1: number, segmentsPerQuarter: number): Vec2[] {
  let sweep = t1 - t0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const minor = scale(perpLeft(major), ratio);
  const n = Math.max(4, Math.ceil((sweep / (Math.PI / 2)) * segmentsPerQuarter));
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + (sweep * i) / n;
    out.push(add(c, add(scale(major, Math.cos(t)), scale(minor, Math.sin(t)))));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Boolean operations (polygon-clipping wrappers)
// ---------------------------------------------------------------------------------------------

function ringToPc(r: Ring): PcRing {
  const out: PcRing = r.map((p) => [p.x, p.y]);
  if (r.length) out.push([r[0].x, r[0].y]);
  return out;
}
function polyToPc(p: Poly): PcPolygon {
  return [ringToPc(p.outer), ...p.holes.map(ringToPc)];
}
function ringFromPc(r: PcRing): Ring {
  return cleanRing(r.map(([x, y]) => ({ x, y })));
}
function fromPc(m: PcMulti): Poly[] {
  const out: Poly[] = [];
  for (const poly of m) {
    if (!poly.length) continue;
    const outer = ensureCCW(ringFromPc(poly[0]));
    if (outer.length < 3) continue;
    const holes = poly
      .slice(1)
      .map((h) => ensureCW(ringFromPc(h)))
      .filter((h) => h.length >= 3);
    out.push({ outer, holes });
  }
  return out;
}
const toGeom = (ps: Poly[]): PcPolygon[] => ps.map(polyToPc);

export const polyFromRing = (r: Ring): Poly => ({ outer: ensureCCW(r), holes: [] });
export const polyFromRect = (r: Rect): Poly => polyFromRing(rectToRing(r));

export function union(ps: Poly[]): Poly[] {
  if (!ps.length) return [];
  const [first, ...rest] = toGeom(ps);
  return fromPc(polygonClipping.union(first, ...rest));
}
export function difference(a: Poly[], b: Poly[]): Poly[] {
  if (!a.length) return [];
  if (!b.length) return union(a);
  return fromPc(polygonClipping.difference(toGeom(a), ...toGeom(b)));
}
export function intersection(a: Poly[], b: Poly[]): Poly[] {
  if (!a.length || !b.length) return [];
  return fromPc(polygonClipping.intersection(toGeom(a), toGeom(b)));
}
export function xorArea(a: Poly[], b: Poly[]): number {
  if (!a.length) return polysArea(b);
  if (!b.length) return polysArea(a);
  return polysArea(fromPc(polygonClipping.xor(toGeom(a), toGeom(b))));
}

/**
 * Clip polygons to the half-plane on the side of `normal` from the line through `point`.
 */
export function clipHalfPlane(ps: Poly[], point: Vec2, normal: Vec2, big = 1000): Poly[] {
  const n = normalize(normal);
  const t = perpLeft(n);
  const a = add(point, scale(t, -big));
  const b = add(point, scale(t, big));
  const half: Ring = [a, b, add(b, scale(n, big)), add(a, scale(n, big))];
  return intersection(ps, [polyFromRing(half)]);
}

/** All boundary edges of polygons with the outward (free-space) normal. */
export interface BoundaryEdge {
  a: Vec2;
  b: Vec2;
  /** Unit direction a → b. */
  t: Vec2;
  /** Unit normal pointing out of the solid. */
  n: Vec2;
  length: number;
  /** Index of the polygon in the input array. */
  poly: number;
}
export function boundaryEdges(ps: Poly[]): BoundaryEdge[] {
  const out: BoundaryEdge[] = [];
  ps.forEach((p, pi) => {
    for (const ring of [ensureCCW(p.outer), ...p.holes.map(ensureCW)]) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        const l = dist(a, b);
        if (l < 1e-6) continue;
        const t = scale(sub(b, a), 1 / l);
        out.push({ a, b, t, n: perpRight(t), length: l, poly: pi });
      }
    }
  });
  return out;
}

/** Snap to a 1/10 mm grid to keep boolean outputs tidy. */
export function snapPoly(p: Poly, q = 1e4): Poly {
  const s = (r: Ring): Ring => r.map((v) => ({ x: Math.round(v.x * q) / q, y: Math.round(v.y * q) / q }));
  return { outer: cleanRing(s(p.outer)), holes: p.holes.map((h) => cleanRing(s(h))) };
}
