/**
 * Opening detection. Door and window openings are already cut out of the wall footprints, so an
 * opening is a free rectangle between two facing jamb edges. Each gap is then matched to the
 * A-PENCERE window symbols (bounding-box overlap) and A-KAPI door symbols (hinge on a jamb,
 * radius ≈ gap width). A gap with neither is an open passage.
 */
import { CONFIG } from '../config';
import type { DoorSymbol, WindowSymbol } from '../dxf/classify';
import {
  add,
  angleDiff,
  type BoundaryEdge,
  boundaryEdges,
  dist,
  distPointSegment,
  dot,
  fromAngle,
  intersection,
  type Poly,
  pointInPoly,
  polyFromRing,
  polysArea,
  type Rect,
  type Ring,
  rectIoU,
  ringBBox,
  scale,
  sub,
  type Vec2,
} from './geom';

/** A rectangular opening through a wall, in an oriented frame. */
export interface Gap {
  id: string;
  /** Corner of the opening; the rectangle is origin + s·u + w·v, s ∈ [0,width], w ∈ [0,depth]. */
  origin: Vec2;
  /** Unit vector along the opening (jamb to jamb). */
  u: Vec2;
  /** Unit vector across the wall (thickness direction). */
  v: Vec2;
  width: number;
  depth: number;
  rect: Rect;
  ring: Ring;
  center: Vec2;
  /** The two jamb segments (each spans the wall thickness). */
  jambs: [[Vec2, Vec2], [Vec2, Vec2]];
}

export type GapMatch = { kind: 'window'; gap: Gap; symbol: WindowSymbol; iou: number } | { kind: 'door'; gap: Gap; symbol: DoorSymbol } | { kind: 'passage'; gap: Gap };

export interface GapDetection {
  gaps: Gap[];
  matches: GapMatch[];
  unmatchedWindows: WindowSymbol[];
  unmatchedDoors: DoorSymbol[];
  warnings: string[];
}

/** Canonical axis direction: +x for x-ish vectors, +y for y-ish ones. */
function canonical(d: Vec2): Vec2 {
  if (Math.abs(d.x) >= Math.abs(d.y)) return d.x >= 0 ? d : scale(d, -1);
  return d.y >= 0 ? d : scale(d, -1);
}

function makeGap(e1: BoundaryEdge, lo: number, hi: number, width: number, index: number): Gap {
  // Frame from jamb e1: u = its outward normal (towards e2), v = along the jamb.
  let u = e1.n;
  let v = e1.t;
  let origin = add(e1.a, scale(v, lo - dot(e1.a, v)));
  // Re-express with canonical directions so origin is the min corner.
  const cu = canonical(u);
  const cv = canonical(v);
  if (dot(cu, u) < 0) origin = add(origin, scale(u, width));
  if (dot(cv, v) < 0) origin = add(origin, scale(v, hi - lo));
  u = cu;
  v = cv;
  const depth = hi - lo;
  const ring: Ring = [origin, add(origin, scale(u, width)), add(add(origin, scale(u, width)), scale(v, depth)), add(origin, scale(v, depth))];
  const jambA: [Vec2, Vec2] = [origin, add(origin, scale(v, depth))];
  const jambB: [Vec2, Vec2] = [add(origin, scale(u, width)), add(add(origin, scale(u, width)), scale(v, depth))];
  return {
    id: `G${index + 1}`,
    origin,
    u,
    v,
    width,
    depth,
    rect: ringBBox(ring),
    ring,
    center: add(origin, add(scale(u, width / 2), scale(v, depth / 2))),
    jambs: [jambA, jambB],
  };
}

export function detectGaps(walls: Poly[], wallUnion: Poly[]): Gap[] {
  const G = CONFIG.gaps;
  const edges = boundaryEdges(walls);
  // A jamb is the end face of a wall: the wall continues behind it at least as far as the face
  // is long. The side face of a short stub (e.g. a 40 cm wall piece beside a door) is short too,
  // but has only the stub's thickness behind it — it must not open a "passage" across the room.
  const isJamb = (e: BoundaryEdge): boolean => {
    const mid = scale(add(e.a, e.b), 0.5);
    const behind = add(mid, scale(e.n, -e.length * 0.9));
    return wallUnion.some((w) => pointInPoly(behind, w));
  };
  const short = edges.filter((e) => e.length <= G.maxJambLength && isJamb(e));
  const found: { e1: BoundaryEdge; e2: BoundaryEdge; lo: number; hi: number; width: number }[] = [];

  for (const e1 of short) {
    let best: { e2: BoundaryEdge; lo: number; hi: number; width: number } | null = null;
    for (const e2 of edges) {
      if (e2 === e1) continue;
      if (dot(e1.n, e2.n) > -0.999) continue; // must face each other
      const gapW = dot(sub(e2.a, e1.a), e1.n);
      if (gapW < G.minWidth || gapW > G.maxWidth) continue;
      // Projection of both edges onto e1's direction.
      const t1a = dot(e1.a, e1.t);
      const t1b = dot(e1.b, e1.t);
      const t2a = dot(e2.a, e1.t);
      const t2b = dot(e2.b, e1.t);
      const lo = Math.max(Math.min(t1a, t1b), Math.min(t2a, t2b));
      const hi = Math.min(Math.max(t1a, t1b), Math.max(t2a, t2b));
      const overlap = hi - lo;
      if (overlap < 0.03 || overlap < e1.length * G.minOverlapRatio) continue;
      if (e2.length <= G.maxJambLength && overlap < e2.length * G.minOverlapRatio) continue;
      if (best && gapW >= best.width) continue;
      // The rectangle between the jambs must be free of wall: cheap point samples first,
      // then an exact boolean test.
      const base = add(e1.a, scale(e1.t, lo - t1a));
      const at = (fu: number, fv: number): Vec2 => add(add(base, scale(e1.n, gapW * fu)), scale(e1.t, overlap * fv));
      const samples = [at(0.5, 0.5), at(0.15, 0.5), at(0.85, 0.5), at(0.5, 0.15), at(0.5, 0.85)];
      if (samples.some((p) => wallUnion.some((w) => pointInPoly(p, w)))) continue;
      const shrink = 0.004;
      const p0 = add(add(base, scale(e1.n, shrink)), scale(e1.t, shrink));
      const ring: Ring = [
        p0,
        add(p0, scale(e1.n, gapW - 2 * shrink)),
        add(add(p0, scale(e1.n, gapW - 2 * shrink)), scale(e1.t, overlap - 2 * shrink)),
        add(p0, scale(e1.t, overlap - 2 * shrink)),
      ];
      if (polysArea(intersection([polyFromRing(ring)], wallUnion)) > 1e-6) continue;
      best = { e2, lo, hi, width: gapW };
    }
    if (best) found.push({ e1, ...best });
  }

  // Each opening is found from both jambs: keep one per rectangle.
  const gaps: Gap[] = [];
  for (const f of found) {
    const g = makeGap(f.e1, f.lo, f.hi, f.width, gaps.length);
    if (gaps.some((h) => dist(h.center, g.center) < 1e-3 && Math.abs(h.width - g.width) < 1e-3)) continue;
    gaps.push(g);
  }
  // Stable ordering: by y then x of the centre (south to north, west to east).
  gaps.sort((a, b) => a.center.y - b.center.y || a.center.x - b.center.x);
  gaps.forEach((g, i) => {
    g.id = `G${i + 1}`;
  });
  return gaps;
}

export function matchGaps(gaps: Gap[], windows: WindowSymbol[], doors: DoorSymbol[]): GapDetection {
  const tol = CONFIG.tolerance.point;
  const warnings: string[] = [];
  const matches = new Map<Gap, GapMatch>();
  const unmatchedWindows: WindowSymbol[] = [];
  const unmatchedDoors: DoorSymbol[] = [];

  for (const w of windows) {
    let best: { gap: Gap; iou: number } | null = null;
    for (const g of gaps) {
      const iou = rectIoU(g.rect, w.rect);
      if (iou >= CONFIG.gaps.windowMinIoU && (!best || iou > best.iou)) best = { gap: g, iou };
    }
    if (!best) {
      unmatchedWindows.push(w);
      continue;
    }
    if (matches.has(best.gap)) warnings.push(`Gap ${best.gap.id} matches more than one opening symbol; keeping the first.`);
    else matches.set(best.gap, { kind: 'window', gap: best.gap, symbol: w, iou: best.iou });
  }

  const angTol = (CONFIG.tolerance.angleDeg * Math.PI) / 180;
  for (const d of doors) {
    let best: { gap: Gap; err: number } | null = null;
    const closedDir = fromAngle(d.closedAngle);
    for (const g of gaps) {
      const onJamb = g.jambs.some(([a, b]) => distPointSegment(d.hinge, a, b) <= tol);
      if (!onJamb) continue;
      const dirErr = Math.min(angleDiff(d.closedAngle, Math.atan2(g.u.y, g.u.x)), angleDiff(d.closedAngle, Math.atan2(-g.u.y, -g.u.x)));
      if (dirErr > angTol) continue;
      const widthErr = Math.abs(d.radius - g.width);
      if (widthErr > Math.max(tol, d.radius * CONFIG.tolerance.radiusRel)) continue;
      // The closed leaf must run across the opening.
      const tip = add(d.hinge, scale(closedDir, d.radius));
      const tipOnOtherJamb = g.jambs.some(([a, b]) => distPointSegment(tip, a, b) <= Math.max(tol, widthErr + tol));
      if (!tipOnOtherJamb) continue;
      const err = widthErr + dirErr;
      if (!best || err < best.err) best = { gap: g, err };
    }
    if (!best) {
      unmatchedDoors.push(d);
      continue;
    }
    if (matches.has(best.gap)) warnings.push(`Gap ${best.gap.id} matches both a window and a door symbol; keeping the window.`);
    else matches.set(best.gap, { kind: 'door', gap: best.gap, symbol: d });
  }

  for (const g of gaps) if (!matches.has(g)) matches.set(g, { kind: 'passage', gap: g });
  for (const w of unmatchedWindows) warnings.push(`Window symbol (${w.handles.join(',')}) matches no opening in the walls.`);
  for (const d of unmatchedDoors) warnings.push(`Door symbol (arc ${d.arc.handle}) matches no opening in the walls.`);

  return { gaps, matches: gaps.map((g) => matches.get(g)!), unmatchedWindows, unmatchedDoors, warnings };
}
