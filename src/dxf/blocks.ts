/**
 * Block references (INSERT) and object coordinate systems.
 * - An INSERT is replaced by its block's entities, transformed by the insertion point, scale,
 *   rotation and base point (nested blocks recurse). Entities on layer "0" inside a block take
 *   the INSERT's layer, as in CAD.
 * - Entities whose extrusion points down (0, 0, −1) are mirrored in X (their OCS), which is how
 *   CAD stores many mirrored arcs and blocks.
 */
import { arcPoints, ellipsePoints, type Vec2 } from '../plan/geom';
import type { DxfEntity } from './entities';

/** 2D affine map: (x, y) → (a·x + c·y + tx, b·x + d·y + ty). */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
export const MIRROR_X: Affine = { a: -1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/** m ∘ n (apply n first). */
export function compose(m: Affine, n: Affine): Affine {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    tx: m.a * n.tx + m.c * n.ty + m.tx,
    ty: m.b * n.tx + m.d * n.ty + m.ty,
  };
}

/** Insertion transform: translate(position) · rotate · scale · translate(−base). */
export function insertTransform(position: Vec2, base: Vec2, sx: number, sy: number, rotationRad: number): Affine {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const lin: Affine = { a: cos * sx, b: sin * sx, c: -sin * sy, d: cos * sy, tx: 0, ty: 0 };
  const toBase: Affine = { ...IDENTITY, tx: -base.x, ty: -base.y };
  const at: Affine = { ...IDENTITY, tx: position.x, ty: position.y };
  return compose(at, compose(lin, toBase));
}

const apply = (m: Affine, p: Vec2): Vec2 => ({ x: m.a * p.x + m.c * p.y + m.tx, y: m.b * p.x + m.d * p.y + m.ty });
const applyLinear = (m: Affine, p: Vec2): Vec2 => ({ x: m.a * p.x + m.c * p.y, y: m.b * p.x + m.d * p.y });

/** Transform a normalised entity. Arcs under non-uniform scale become polylines. */
export function transformEntity(e: DxfEntity, m: Affine, segmentsPerQuarter: number): DxfEntity {
  const det = m.a * m.d - m.b * m.c;
  const mirror = det < 0;
  const sx = Math.hypot(m.a, m.b);
  const sy = Math.hypot(m.c, m.d);
  const uniform = Math.abs(sx - sy) <= 1e-6 * Math.max(sx, sy, 1e-9);
  const P = (p: Vec2): Vec2 => apply(m, p);
  const ang = (c: Vec2, p: Vec2): number => Math.atan2(p.y - c.y, p.x - c.x);
  switch (e.kind) {
    case 'line':
      return { ...e, a: P(e.a), b: P(e.b) };
    case 'polyline':
      return {
        ...e,
        vertices: e.vertices.map((v) => ({ ...P(v), bulge: mirror ? -v.bulge : v.bulge })),
        points: e.points.map(P),
      };
    case 'arc': {
      if (!uniform) {
        const pts = arcPoints(e.center, e.radius, e.startAngle, e.endAngle, segmentsPerQuarter).map(P);
        return { ...e, kind: 'polyline', vertices: pts.map((p) => ({ ...p, bulge: 0 })), closed: false, points: pts };
      }
      const c = P(e.center);
      const s = P({ x: e.center.x + Math.cos(e.startAngle) * e.radius, y: e.center.y + Math.sin(e.startAngle) * e.radius });
      const t = P({ x: e.center.x + Math.cos(e.endAngle) * e.radius, y: e.center.y + Math.sin(e.endAngle) * e.radius });
      // A mirror reverses the direction: the image runs CCW from the image of the end.
      const startAngle = mirror ? ang(c, t) : ang(c, s);
      let endAngle = mirror ? ang(c, s) : ang(c, t);
      const sweep = (((e.endAngle - e.startAngle) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
      while (endAngle <= startAngle) endAngle += 2 * Math.PI;
      if (Math.abs(endAngle - startAngle - sweep) > 1e-6 && sweep >= 2 * Math.PI - 1e-9) endAngle = startAngle + 2 * Math.PI;
      return { ...e, center: c, radius: e.radius * sx, startAngle, endAngle };
    }
    case 'circle':
      return { ...e, center: P(e.center), radius: e.radius * Math.sqrt(sx * sy) };
    case 'ellipse': {
      if (!uniform) {
        const pts = ellipsePoints(e.center, e.majorAxis, e.ratio, e.startParam, e.endParam, segmentsPerQuarter).map(P);
        return { ...e, kind: 'polyline', vertices: pts.map((p) => ({ ...p, bulge: 0 })), closed: false, points: pts };
      }
      return {
        ...e,
        center: P(e.center),
        majorAxis: applyLinear(m, e.majorAxis),
        startParam: mirror ? -e.endParam : e.startParam,
        endParam: mirror ? -e.startParam : e.endParam,
      };
    }
    case 'text': {
      const rot = (Math.atan2(m.b, m.a) * 180) / Math.PI;
      return { ...e, position: P(e.position), height: e.height * sy, rotationDeg: e.rotationDeg + rot };
    }
    case 'hatch':
      return { ...e, loops: e.loops.map((l) => l.map(P)) };
    case 'dimension':
      return { ...e, points: e.points.map(P) };
    case 'unsupported':
      return { ...e, anchor: e.anchor ? P(e.anchor) : null };
  }
}
