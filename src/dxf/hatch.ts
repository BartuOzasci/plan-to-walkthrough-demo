/**
 * HATCH entity handler for dxf-parser (which has none and would silently skip every hatch).
 * Parses pattern name, solid flag and boundary loops (polyline paths and line / arc / ellipse /
 * spline edge paths). Pattern definition lines and seed points are skipped.
 */
import { arcPoints, bulgePoints, ellipsePoints, type Vec2 } from '../plan/geom';

export interface HatchGroup {
  code: number;
  value: number | string | boolean;
}
/** The subset of dxf-parser's DxfArrayScanner this handler needs. */
export interface HatchScanner {
  next(): HatchGroup;
  lastReadGroup: HatchGroup;
}
export interface ParsedHatch {
  type: 'HATCH';
  handle: string;
  layer: string;
  patternName: string;
  solid: boolean;
  loops: Vec2[][];
  parseError?: string;
}

const SEGMENTS = 12;
const DEG = Math.PI / 180;

class GroupReader {
  i = 0;
  constructor(private readonly groups: HatchGroup[]) {}
  get done(): boolean {
    return this.i >= this.groups.length;
  }
  peek(): HatchGroup | undefined {
    return this.groups[this.i];
  }
  /** Read the next group, which must have `code`. */
  expect(code: number): HatchGroup {
    const g = this.groups[this.i];
    if (!g || g.code !== code) throw new Error(`HATCH: expected group ${code}, got ${g ? g.code : 'end'} at #${this.i}`);
    this.i++;
    return g;
  }
  num(code: number): number {
    return Number(this.expect(code).value);
  }
  /** Read a group if it has `code`, otherwise return undefined. */
  opt(code: number): HatchGroup | undefined {
    const g = this.groups[this.i];
    if (g && g.code === code) {
      this.i++;
      return g;
    }
    return undefined;
  }
  point(cx: number, cy: number): Vec2 {
    return { x: this.num(cx), y: this.num(cy) };
  }
}

function readPolylinePath(r: GroupReader): Vec2[] {
  const hasBulge = r.num(72) !== 0;
  r.opt(73); // closed flag — hatch boundaries are always closed
  const n = r.num(93);
  const verts: { p: Vec2; bulge: number }[] = [];
  for (let k = 0; k < n; k++) {
    const p = r.point(10, 20);
    const b = hasBulge ? Number(r.opt(42)?.value ?? 0) : 0;
    verts.push({ p, bulge: b });
  }
  const pts: Vec2[] = [];
  verts.forEach((v, k) => {
    if (k === 0) pts.push(v.p);
    const next = verts[(k + 1) % verts.length];
    const seg = bulgePoints(v.p, next.p, v.bulge, SEGMENTS);
    if (k < verts.length - 1) pts.push(...seg);
    else pts.push(...seg.slice(0, -1)); // closing segment: skip the repeated first vertex
  });
  return pts;
}

function readEdgePath(r: GroupReader): Vec2[] {
  const nEdges = r.num(93);
  const pts: Vec2[] = [];
  const push = (seq: Vec2[]): void => {
    for (const p of seq) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1e-9) pts.push(p);
    }
  };
  for (let k = 0; k < nEdges; k++) {
    const type = r.num(72);
    if (type === 1) {
      push([r.point(10, 20), r.point(11, 21)]);
    } else if (type === 2) {
      const c = r.point(10, 20);
      const radius = r.num(40);
      const a0 = r.num(50) * DEG;
      const a1 = r.num(51) * DEG;
      const ccw = Number(r.opt(73)?.value ?? 1) !== 0;
      // Clockwise edges store negated angles: the arc runs CW from −a0 to −a1.
      push(ccw ? arcPoints(c, radius, a0, a1, SEGMENTS) : arcPoints(c, radius, -a1, -a0, SEGMENTS).reverse());
    } else if (type === 3) {
      const c = r.point(10, 20);
      const major = r.point(11, 21);
      const ratio = r.num(40);
      const a0 = r.num(50) * DEG;
      const a1 = r.num(51) * DEG;
      const ccw = Number(r.opt(73)?.value ?? 1) !== 0;
      push(ccw ? ellipsePoints(c, major, ratio, a0, a1, SEGMENTS) : ellipsePoints(c, major, ratio, -a1, -a0, SEGMENTS).reverse());
    } else if (type === 4) {
      r.num(94); // degree
      r.opt(73); // rational
      r.opt(74); // periodic
      const nKnots = r.num(95);
      const nCtrl = r.num(96);
      for (let q = 0; q < nKnots; q++) r.expect(40);
      const ctrl: Vec2[] = [];
      for (let q = 0; q < nCtrl; q++) {
        ctrl.push(r.point(10, 20));
        r.opt(42);
      }
      const fit = r.opt(97);
      if (fit) {
        for (let q = 0; q < Number(fit.value); q++) r.point(11, 21);
        if (r.peek()?.code === 12) r.point(12, 22);
        if (r.peek()?.code === 13) r.point(13, 23);
      }
      push(ctrl); // control polygon is a sufficient approximation for classification
    } else {
      throw new Error(`HATCH: unknown edge type ${type}`);
    }
  }
  if (pts.length > 2) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) pts.pop();
  }
  return pts;
}

function interpret(groups: HatchGroup[]): ParsedHatch {
  const h: ParsedHatch = { type: 'HATCH', handle: '', layer: '', patternName: '', solid: false, loops: [] };
  const r = new GroupReader(groups);
  try {
    while (!r.done) {
      const g = r.peek()!;
      if (g.code === 91) {
        r.i++;
        const nPaths = Number(g.value);
        for (let p = 0; p < nPaths; p++) {
          const flags = r.num(92);
          const loop = flags & 2 ? readPolylinePath(r) : readEdgePath(r);
          const nSrc = Number(r.opt(97)?.value ?? 0);
          for (let s = 0; s < nSrc; s++) r.opt(330);
          if (loop.length >= 2) h.loops.push(loop);
        }
        continue;
      }
      r.i++;
      if (g.code === 5) h.handle = String(g.value);
      else if (g.code === 8) h.layer = String(g.value);
      else if (g.code === 2) h.patternName = String(g.value);
      else if (g.code === 70) h.solid = Number(g.value) === 1;
    }
  } catch (err) {
    h.parseError = err instanceof Error ? err.message : String(err);
    // Make sure handle / layer / pattern are still known even if the boundary was malformed.
    for (const g of groups) {
      if (g.code === 5 && !h.handle) h.handle = String(g.value);
      else if (g.code === 8 && !h.layer) h.layer = String(g.value);
      else if (g.code === 2 && !h.patternName) h.patternName = String(g.value);
    }
  }
  return h;
}

/** Register with `parser.registerEntityHandler(HatchEntityHandler)`. */
export class HatchEntityHandler {
  public ForEntityName = 'HATCH';
  public parseEntity(scanner: HatchScanner, _curr: HatchGroup): ParsedHatch {
    const groups: HatchGroup[] = [];
    let g = scanner.next();
    while (g.code !== 0) {
      groups.push(g);
      g = scanner.next();
    }
    // scanner.lastReadGroup now holds the 0-group that starts the next entity, as dxf-parser expects.
    return interpret(groups);
  }
}
