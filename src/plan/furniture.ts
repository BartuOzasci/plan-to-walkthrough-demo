/**
 * Furniture planning (pure, runs under Node too).
 *
 * 1. Every A-MOBILYA outline is classified from the room it sits in (point-in-polygon), its size
 *    and aspect ratio, the walls it backs onto and its neighbours (chairs around a table, sofa
 *    modules that touch, sink / hob circles inside a counter, a pillow zone inside a bed…).
 *    Its orientation comes from the same analysis: the back goes against the nearest wall, beds
 *    put the headboard on the wall side (confirmed by the pillow rectangle), chairs face their
 *    table, the WC faces away from its cistern.
 * 2. Extras that are not in the DXF are placed in free space: fridge at the free end of the
 *    counter run, bar stools on the island's open side, desk chair, pendants, rugs, floor lamp,
 *    plants, wall art, curtains, towel rail, coat rack, door mat, balcony table + chairs, planters.
 * Anything that matches no rule is returned as unclassified (logged + drawn red).
 */

import { CONFIG } from '../config';
import type { FurnitureSource } from '../dxf/classify';
import { doorZones, zoneOverlap } from './doorzones';
import { add, dist, dot, fmt, perpLeft, pointInPoly, type Rect, type Ring, rectArea, rectCenter, rectH, rectW, scale, sub, type Vec2 } from './geom';
import type { DoorOpening, PlanModel, Room, WindowOpening } from './model';
import { roomAt } from './model';

export type FurnitureType =
  | 'sofa'
  | 'coffeeTable'
  | 'tvUnit'
  | 'diningTable'
  | 'diningChair'
  | 'counter'
  | 'island'
  | 'barStool'
  | 'fridge'
  | 'bed'
  | 'nightstand'
  | 'wardrobe'
  | 'desk'
  | 'deskChair'
  | 'bathtub'
  | 'wc'
  | 'vanity'
  | 'shoeCabinet'
  | 'coatRack'
  | 'rug'
  | 'floorLamp'
  | 'pendant'
  | 'plant'
  | 'curtain'
  | 'art'
  | 'towelRail'
  | 'balconyTable'
  | 'balconyChair'
  | 'planter';

export type EndKind = 'arm' | 'corner' | 'open';

/** Local frame of an item: +X = `xAxis`, +Z (three.js local) = `front`, footprint w × d centred on `center`. */
export interface ItemFrame {
  center: Vec2;
  front: Vec2;
  xAxis: Vec2;
  w: number;
  d: number;
}

export interface Fixture {
  kind: 'sink' | 'hob';
  /** Local coordinates (x along xAxis, z along front). */
  x: number;
  z: number;
  r: number;
}

export interface PlacementParams {
  /** Sofa module ends at local −X / +X. */
  ends?: { minX: EndKind; maxX: EndKind };
  fixtures?: Fixture[];
  /** Kitchen: local x spans along the back wall. */
  wallCabinets?: [number, number][];
  backsplash?: [number, number][];
  hood?: [number, number] | null;
  /** Bed: depth of the pillow zone from the head end; double bed; max headboard height. */
  pillowZone?: number;
  double?: boolean;
  headboardMax?: number;
  /** Island: worktop overhang towards +Z. */
  overhang?: number;
  /** TV width on the wall above a TV unit. */
  tvWidth?: number;
  /** Curtain: window width, panel drop (bottom height), rod height. */
  windowWidth?: number;
  bottom?: number;
  rod?: number;
  /** Rug / art / plant variation. */
  variant?: number;
  /** Pendant bottom height. */
  dropTo?: number;
  /** Nightstand: carries a table lamp. */
  lamp?: boolean;
  /** Fridge: side (local ±X) of the door hinge. */
  hinge?: 1 | -1;
  /** Bar stool / chair height variant. */
  seat?: number;
}

export interface Placement {
  id: string;
  type: FurnitureType;
  label: string;
  roomId: string | null;
  frame: ItemFrame;
  /** Base height (wall-mounted items, pendants). */
  elevation: number;
  height: number;
  /** DXF handles this item was built from. */
  sources: string[];
  fromDxf: boolean;
  /** Collides with the player (rugs, art, curtains, pendants do not). */
  collide: boolean;
  /** Gap between the item's back and the wall. */
  backGap: number;
  params: PlacementParams;
}

export interface LightAnchor {
  kind: 'pendant' | 'tableLamp' | 'floorLamp';
  roomId: string | null;
  position: Vec2;
  height: number;
}

export interface FurniturePlan {
  placements: Placement[];
  unclassified: { source: FurnitureSource; reason: string }[];
  lights: LightAnchor[];
  warnings: string[];
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------

const DIRS: Vec2[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];
const neg = (v: Vec2): Vec2 => ({ x: -v.x, y: -v.y });

export function frameFromRect(r: Rect, front: Vec2): ItemFrame {
  const xAxis = perpLeft(front);
  const alongX = Math.abs(xAxis.x) > 0.5;
  return { center: rectCenter(r), front, xAxis, w: alongX ? rectW(r) : rectH(r), d: alongX ? rectH(r) : rectW(r) };
}

export function frameAt(center: Vec2, front: Vec2, w: number, d: number): ItemFrame {
  return { center, front, xAxis: perpLeft(front), w, d };
}

/** Axis-aligned bounds of a frame. */
export function frameRect(f: ItemFrame): Rect {
  const hx = (Math.abs(f.xAxis.x) * f.w) / 2 + (Math.abs(f.front.x) * f.d) / 2;
  const hy = (Math.abs(f.xAxis.y) * f.w) / 2 + (Math.abs(f.front.y) * f.d) / 2;
  return { x0: f.center.x - hx, y0: f.center.y - hy, x1: f.center.x + hx, y1: f.center.y + hy };
}

/** Plan point → local (x along xAxis, z along front). */
export function toLocal(f: ItemFrame, p: Vec2): { x: number; z: number } {
  const d = sub(p, f.center);
  return { x: dot(d, f.xAxis), z: dot(d, f.front) };
}

/** Plan point of a local position. */
export function toPlan(f: ItemFrame, x: number, z: number): Vec2 {
  return add(f.center, add(scale(f.xAxis, x), scale(f.front, z)));
}

const overlaps = (a: Rect, b: Rect, m = 0): boolean => a.x0 < b.x1 + m && b.x0 < a.x1 + m && a.y0 < b.y1 + m && b.y0 < a.y1 + m;
const touches = (a: Rect, b: Rect, tol = 0.012): boolean => overlaps(a, b, tol) && !overlaps(a, b, -tol);
const contains = (outer: Rect, inner: Rect, tol = 0.01): boolean =>
  inner.x0 >= outer.x0 - tol && inner.x1 <= outer.x1 + tol && inner.y0 >= outer.y0 - tol && inner.y1 <= outer.y1 + tol;
const grow = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, y0: r.y0 - m, x1: r.x1 + m, y1: r.y1 + m });
const rectDist = (a: Rect, b: Rect): number => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
const minDim = (r: Rect): number => Math.min(rectW(r), rectH(r));
const maxDim = (r: Rect): number => Math.max(rectW(r), rectH(r));

function rings(room: Room): Ring[] {
  return [room.poly.outer, ...room.poly.holes];
}

/** Gap from the rect side facing `dir` to the nearest room boundary edge parallel to that side. */
function wallGap(r: Rect, dir: Vec2, room: Room): number {
  const horizontal = Math.abs(dir.y) > 0.5; // side is a horizontal line (normal ±y)
  const side = dir.x > 0.5 ? r.x1 : dir.x < -0.5 ? r.x0 : dir.y > 0.5 ? r.y1 : r.y0;
  const [lo, hi] = horizontal ? [r.x0, r.x1] : [r.y0, r.y1];
  let best = Infinity;
  for (const ring of rings(room)) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const isH = Math.abs(a.y - b.y) < 1e-6;
      const isV = Math.abs(a.x - b.x) < 1e-6;
      if (horizontal ? !isH : !isV) continue;
      const coord = horizontal ? a.y : a.x;
      const [e0, e1] = horizontal ? [Math.min(a.x, b.x), Math.max(a.x, b.x)] : [Math.min(a.y, b.y), Math.max(a.y, b.y)];
      if (Math.min(hi, e1) - Math.max(lo, e0) < 0.05) continue;
      const gap = (coord - side) * (horizontal ? dir.y : dir.x);
      if (gap >= -0.02) best = Math.min(best, Math.max(0, gap));
    }
  }
  return best;
}

/** The side of a rect that backs onto a wall (long sides first). */
function backOf(r: Rect, room: Room, longSidesOnly = true): { dir: Vec2; gap: number } {
  const longX = rectW(r) >= rectH(r);
  const cands = longSidesOnly && Math.abs(rectW(r) - rectH(r)) > 0.05 ? (longX ? DIRS.slice(2) : DIRS.slice(0, 2)) : DIRS;
  let best = { dir: cands[0], gap: Infinity };
  for (const d of cands) {
    const g = wallGap(r, d, room);
    if (g < best.gap) best = { dir: d, gap: g };
  }
  if (best.gap === Infinity) {
    // Not near a wall: face the room centre.
    const c = rectCenter(r);
    const rc = rectCenter(room.bbox);
    const toward = longX ? { x: 0, y: Math.sign(rc.y - c.y) || 1 } : { x: Math.sign(rc.x - c.x) || 1, y: 0 };
    best = { dir: neg(toward), gap: Infinity };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------------------------

interface Ctx {
  plan: PlanModel;
  out: Placement[];
  lights: LightAnchor[];
  warnings: string[];
  next: number;
}

function place(ctx: Ctx, p: Omit<Placement, 'id'>): Placement {
  const pl: Placement = { ...p, id: `F${++ctx.next}` };
  ctx.out.push(pl);
  return pl;
}

const base = (type: FurnitureType, label: string, room: Room | undefined, frame: ItemFrame, height: number, extra: Partial<Placement> = {}): Omit<Placement, 'id'> => ({
  type,
  label,
  roomId: room?.id ?? null,
  frame,
  elevation: 0,
  height,
  sources: [],
  fromDxf: false,
  collide: true,
  backGap: 0,
  params: {},
  ...extra,
});

function windowsOf(plan: PlanModel): WindowOpening[] {
  return plan.openings.filter((o): o is WindowOpening => o.kind === 'window');
}
function doorsOf(plan: PlanModel): DoorOpening[] {
  return plan.openings.filter((o): o is DoorOpening => o.kind === 'door');
}

/** Bounding boxes of the door swings (hinge + closed + open leaf positions). */
function swingRects(plan: PlanModel): Rect[] {
  return doorsOf(plan).map((d) => {
    const c = d.hinge;
    const a = add(c, scale({ x: Math.cos(d.closedAngle), y: Math.sin(d.closedAngle) }, d.width));
    const b = add(c, scale({ x: Math.cos(d.openAngle), y: Math.sin(d.openAngle) }, d.width));
    const xs = [c.x, a.x, b.x, a.x + b.x - c.x];
    const ys = [c.y, a.y, b.y, a.y + b.y - c.y];
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  });
}

/** Spans (in local x of `f`) of windows in the wall right behind the frame. */
function windowSpansBehind(plan: PlanModel, f: ItemFrame, backGap: number): [number, number][] {
  const spans: [number, number][] = [];
  const backLine = -f.d / 2 - (Number.isFinite(backGap) ? backGap : 0);
  for (const w of windowsOf(plan)) {
    const g = w.gap;
    const corners = g.ring.map((p) => toLocal(f, p));
    const zMax = Math.max(...corners.map((c) => c.z));
    const zMin = Math.min(...corners.map((c) => c.z));
    if (zMax < backLine - 0.05 || zMin > backLine + 0.05) continue;
    const x0 = Math.min(...corners.map((c) => c.x));
    const x1 = Math.max(...corners.map((c) => c.x));
    if (x1 > -f.w / 2 && x0 < f.w / 2) spans.push([x0, x1]);
  }
  return spans;
}

/** [a,b] minus spans → remaining pieces at least `min` long. */
function subtractSpans(a: number, b: number, spans: [number, number][], min: number): [number, number][] {
  let pieces: [number, number][] = [[a, b]];
  for (const [s0, s1] of spans) {
    pieces = pieces.flatMap(([p0, p1]) => {
      if (s1 <= p0 || s0 >= p1) return [[p0, p1] as [number, number]];
      const r: [number, number][] = [];
      if (s0 > p0) r.push([p0, s0]);
      if (s1 < p1) r.push([s1, p1]);
      return r;
    });
  }
  return pieces.filter(([p0, p1]) => p1 - p0 >= min);
}

/** Things nothing should be placed on: furniture, door swings, columns, and (strict) doorway approaches. */
class Occupancy {
  readonly rects: Rect[] = [];
  /** Walking zones in front of doorways: rugs may lie there, nothing else. */
  readonly approach: Rect[] = [];
  constructor(plan: PlanModel) {
    this.rects.push(...swingRects(plan));
    for (const o of plan.openings) {
      if (o.kind === 'window') continue;
      // Keep a walking zone on both sides of every doorway / passage.
      const g = o.gap;
      const pts = [add(g.origin, scale(g.v, -0.75)), add(add(g.origin, scale(g.u, g.width)), scale(g.v, g.depth + 0.75))];
      this.approach.push({ x0: Math.min(pts[0].x, pts[1].x), y0: Math.min(pts[0].y, pts[1].y), x1: Math.max(pts[0].x, pts[1].x), y1: Math.max(pts[0].y, pts[1].y) });
    }
    for (const c of plan.columns) this.rects.push(c.rect);
  }
  addPlacement(p: Placement): void {
    this.rects.push(frameRect(p.frame));
  }
  free(r: Rect, room: Room | undefined, margin = 0, strict = true): boolean {
    if (strict && this.approach.some((o) => overlaps(o, r, margin))) return false;
    if (room) {
      const inset = grow(r, -0.005);
      const pts = [
        { x: inset.x0, y: inset.y0 },
        { x: inset.x1, y: inset.y0 },
        { x: inset.x1, y: inset.y1 },
        { x: inset.x0, y: inset.y1 },
      ];
      if (!pts.every((p) => pointInPoly(p, room.poly))) return false;
    }
    return !this.rects.some((o) => overlaps(o, r, margin));
  }
}

/** Free wall stretches of a room (local to each boundary edge), minus openings and blockers. */
interface WallSpan {
  a: Vec2;
  b: Vec2;
  inward: Vec2;
  length: number;
}
function freeWallSpans(plan: PlanModel, room: Room, blockers: Placement[], minLen: number): WallSpan[] {
  const out: WallSpan[] = [];
  for (const ring of rings(room)) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const len = dist(a, b);
      if (len < minLen) continue;
      const t = scale(sub(b, a), 1 / len);
      const inward = perpLeft(t);
      const at = (p: Vec2): number => dot(sub(p, a), t);
      const off = (p: Vec2): number => dot(sub(p, a), inward);
      const cuts: [number, number][] = [];
      for (const o of plan.openings) {
        const c = o.gap.ring;
        const offs = c.map(off);
        if (Math.max(...offs) < -0.35 || Math.min(...offs) > 0.03) continue;
        const s = c.map(at);
        cuts.push([Math.min(...s) - 0.12, Math.max(...s) + 0.12]);
      }
      for (const p of blockers) {
        const r = frameRect(p.frame);
        const c = [
          { x: r.x0, y: r.y0 },
          { x: r.x1, y: r.y1 },
          { x: r.x0, y: r.y1 },
          { x: r.x1, y: r.y0 },
        ];
        const offs = c.map(off);
        if (Math.min(...offs) > 0.3 || Math.max(...offs) < -0.02) continue;
        const s = c.map(at);
        cuts.push([Math.min(...s) - 0.1, Math.max(...s) + 0.1]);
      }
      for (const [s0, s1] of subtractSpans(0, len, cuts, minLen)) {
        out.push({ a: add(a, scale(t, s0)), b: add(a, scale(t, s1)), inward, length: s1 - s0 });
      }
    }
  }
  return out.sort((x, y) => y.length - x.length);
}

export function planFurniture(plan: PlanModel): FurniturePlan {
  const F = CONFIG.furniture;
  const ctx: Ctx = { plan, out: [], lights: [], warnings: [], next: 0 };
  const unclassified: FurniturePlan['unclassified'] = [];
  const split = plan.kitchenSplit;
  const inKitchenZone = (p: Vec2, room: Room): boolean =>
    room.type === 'kitchen' || (!!split && split.roomId === room.id && ((split.axis === 'x' ? p.x : p.y) - split.value) * split.kitchenSide > 0);

  // --- sources by kind --------------------------------------------------------------------
  const rects = plan.furniture.filter((s) => s.shape === 'rect');
  const circles = plan.furniture.filter((s) => s.shape === 'circle');
  const ellipses = plan.furniture.filter((s) => s.shape === 'ellipse');
  for (const s of plan.furniture.filter((x) => x.shape === 'polygon')) unclassified.push({ source: s, reason: 'non-rectangular furniture outline' });
  const used = new Set<FurnitureSource>();
  const roomOfSrc = new Map<FurnitureSource, Room | undefined>();
  for (const s of plan.furniture) roomOfSrc.set(s, roomAt(plan, s.center));

  // Fixtures (sink / hob circles) belong to the rectangle that contains them.
  const fixturesOf = new Map<FurnitureSource, FurnitureSource[]>();
  for (const c of circles) {
    const host = rects.find((r) => c.center.x >= r.rect.x0 && c.center.x <= r.rect.x1 && c.center.y >= r.rect.y0 && c.center.y <= r.rect.y1);
    if (host) {
      fixturesOf.set(host, [...(fixturesOf.get(host) ?? []), c]);
      used.add(c);
    }
  }

  const byRoom = new Map<Room, FurnitureSource[]>();
  for (const r of rects) {
    const room = roomOfSrc.get(r);
    if (!room) {
      unclassified.push({ source: r, reason: 'outline is not inside any room' });
      used.add(r);
      continue;
    }
    byRoom.set(room, [...(byRoom.get(room) ?? []), r]);
  }

  const fromDxf = (s: FurnitureSource[]): Partial<Placement> => ({ sources: s.map((x) => x.handle), fromDxf: true });

  for (const [room, list] of byRoom) {
    const free = (): FurnitureSource[] => list.filter((s) => !used.has(s));

    // --- kitchen: counters (rects holding sink / hob circles + touching rects), island -----
    const kitchen = free().filter((s) => inKitchenZone(s.center, room));
    const counters = kitchen.filter((s) => fixturesOf.has(s));
    for (let grew = true; grew; ) {
      grew = false;
      for (const s of kitchen) {
        if (counters.includes(s) || minDim(s.rect) > 0.75) continue;
        if (counters.some((c) => touches(c.rect, s.rect))) {
          counters.push(s);
          grew = true;
        }
      }
    }
    for (const c of counters) {
      used.add(c);
      const back = backOf(c.rect, room);
      const f = frameFromRect(c.rect, neg(back.dir));
      const fixtures: Fixture[] = (fixturesOf.get(c) ?? []).map((x) => {
        const l = toLocal(f, x.center);
        return { kind: (x.radius ?? 0) >= 0.13 ? 'sink' : 'hob', x: l.x, z: l.z, r: x.radius ?? 0.1 };
      });
      // Group hob rings into one cooktop centre (hood above it unless a window is there).
      const hobs = fixtures.filter((x) => x.kind === 'hob');
      const windows = windowSpansBehind(plan, f, back.gap).map(([a, b]) => [a - 0.05, b + 0.05] as [number, number]);
      let hood: [number, number] | null = null;
      if (hobs.length) {
        const hx = hobs.reduce((s, h) => s + h.x, 0) / hobs.length;
        const span: [number, number] = [hx - 0.32, hx + 0.32];
        if (!windows.some(([a, b]) => b > span[0] && a < span[1])) hood = span;
      }
      const cabinets = subtractSpans(-f.w / 2, f.w / 2, [...windows, ...(hood ? [hood] : [])], 0.3);
      const backsplash = subtractSpans(-f.w / 2, f.w / 2, windows, 0.1);
      place(ctx, {
        ...base(
          'counter',
          fixtures.some((x) => x.kind === 'sink') ? 'Kitchen counter (sink)' : hobs.length ? 'Kitchen counter (cooktop)' : 'Kitchen counter',
          room,
          f,
          F.counter.height,
        ),
        ...fromDxf([c, ...(fixturesOf.get(c) ?? [])]),
        backGap: back.gap,
        params: { fixtures, wallCabinets: cabinets, backsplash, hood },
      });
    }
    const counterRects = counters.map((c) => c.rect);
    for (const s of kitchen) {
      if (used.has(s)) continue;
      const area = rectArea(s.rect);
      const away = DIRS.every((d) => wallGap(s.rect, d, room) > 0.3);
      if (area >= 0.6 && area <= 4 && away) {
        used.add(s);
        // Seating side: the long side farther from the counters.
        const longX = rectW(s.rect) >= rectH(s.rect);
        const sides = longX ? DIRS.slice(2) : DIRS.slice(0, 2);
        const sideMid = (d: Vec2): Vec2 => add(rectCenter(s.rect), { x: (d.x * rectW(s.rect)) / 2, y: (d.y * rectH(s.rect)) / 2 });
        const distTo = (d: Vec2): number => Math.min(...counterRects.map((r) => rectDist(r, { x0: sideMid(d).x, y0: sideMid(d).y, x1: sideMid(d).x, y1: sideMid(d).y })), 99);
        const seat = distTo(sides[0]) >= distTo(sides[1]) ? sides[0] : sides[1];
        place(ctx, { ...base('island', 'Kitchen island', room, frameFromRect(s.rect, seat), F.island.height), ...fromDxf([s]), params: { overhang: F.island.overhang } });
      }
    }

    // --- living: dining table + chairs, sofa modules, TV unit, coffee table ----------------
    if (room.type === 'living' || room.type === 'other') {
      const living = free().filter((s) => !inKitchenZone(s.center, room));
      const small = living.filter((s) => maxDim(s.rect) <= 0.6);
      for (const t of living) {
        if (used.has(t) || minDim(t.rect) < 0.6 || maxDim(t.rect) < 0.9) continue;
        const chairs = small.filter((c) => !used.has(c) && rectDist(c.rect, t.rect) <= 0.5);
        if (chairs.length < 2) continue;
        used.add(t);
        const back = backOf(t.rect, room);
        place(ctx, { ...base('diningTable', 'Dining table', room, frameFromRect(t.rect, neg(back.dir)), F.diningTable.height), ...fromDxf([t]) });
        for (const c of chairs) {
          used.add(c);
          const cc = rectCenter(c.rect);
          const tr = t.rect;
          // Face the table: the axis on which the chair lies outside the table.
          const front: Vec2 = cc.y < tr.y0 ? { x: 0, y: 1 } : cc.y > tr.y1 ? { x: 0, y: -1 } : cc.x < tr.x0 ? { x: 1, y: 0 } : { x: -1, y: 0 };
          place(ctx, { ...base('diningChair', 'Dining chair', room, frameFromRect(c.rect, front), F.chair.back), ...fromDxf([c]) });
        }
      }
      // Sofa modules: deep enough to sit on, grouped by touching.
      const seats = free().filter((s) => !inKitchenZone(s.center, room) && minDim(s.rect) >= 0.7 && minDim(s.rect) <= 1.15);
      const groups: FurnitureSource[][] = [];
      for (const s of seats) {
        const g = groups.find((x) => x.some((y) => touches(y.rect, s.rect)));
        if (g) g.push(s);
        else groups.push([s]);
      }
      for (const g of groups) {
        const single = g.length === 1;
        if (single && !(maxDim(g[0].rect) >= 1.5 && backOf(g[0].rect, room).gap <= 0.7)) continue;
        for (const m of g) {
          used.add(m);
          const back = backOf(m.rect, room);
          const f = frameFromRect(m.rect, neg(back.dir));
          const endKind = (sign: 1 | -1): EndKind => {
            const along = f.xAxis;
            const r = m.rect;
            const endCoord = dot(f.center, along) + (sign * f.w) / 2;
            for (const o of g) {
              if (o === m) continue;
              const or = o.rect;
              const oc = [dot({ x: or.x0, y: or.y0 }, along), dot({ x: or.x1, y: or.y1 }, along)].sort((a, b) => a - b);
              // Another module continues straight on past this end → open.
              if (touches(r, or) && ((sign > 0 && oc[0] >= endCoord - 0.02) || (sign < 0 && oc[1] <= endCoord + 0.02))) return 'open';
              // A module on the front side, flush with this end → inside corner.
              const inFront = dot(sub(rectCenter(or), f.center), f.front) > 0;
              const nearEnd = sign > 0 ? oc[1] >= endCoord - 0.05 : oc[0] <= endCoord + 0.05;
              if (touches(r, or) && inFront && nearEnd) return 'corner';
            }
            return 'arm';
          };
          place(ctx, {
            ...base('sofa', g.length > 1 ? 'L-shaped sofa (module)' : 'Sofa', room, f, F.sofa.back),
            ...fromDxf([m]),
            backGap: back.gap,
            params: { ends: { minX: endKind(-1), maxX: endKind(1) } },
          });
        }
      }
      for (const s of free().filter((x) => !inKitchenZone(x.center, room))) {
        const back = backOf(s.rect, room);
        if (minDim(s.rect) <= 0.6 && maxDim(s.rect) >= 1.2 && back.gap <= 0.2) {
          used.add(s);
          const f = frameFromRect(s.rect, neg(back.dir));
          place(ctx, {
            ...base('tvUnit', 'TV unit + wall TV', room, f, F.tvUnit.height),
            ...fromDxf([s]),
            backGap: back.gap,
            params: { tvWidth: Math.min(F.tvUnit.tvWidth, f.w - 0.2) },
          });
        } else if (rectArea(s.rect) <= 1.6 && minDim(s.rect) >= 0.35) {
          used.add(s);
          place(ctx, { ...base('coffeeTable', 'Coffee table', room, frameFromRect(s.rect, neg(back.dir)), F.coffeeTable.height), ...fromDxf([s]) });
        }
      }
    }

    // --- bedroom: bed (+ pillow zone), nightstands, wardrobe / desk ------------------------
    if (room.type === 'bedroom') {
      const desks: ItemFrame[] = [];
      const beds = free()
        .filter((s) => minDim(s.rect) >= 0.85 && maxDim(s.rect) >= 1.8 && maxDim(s.rect) <= 2.3)
        .sort((a, b) => rectArea(b.rect) - rectArea(a.rect));
      const bed = beds[0];
      if (bed) {
        used.add(bed);
        const pillow = free().find((s) => s !== bed && contains(bed.rect, s.rect));
        const longX = rectW(bed.rect) >= rectH(bed.rect);
        const ends = longX ? DIRS.slice(0, 2) : DIRS.slice(2);
        let head: Vec2;
        if (pillow) {
          used.add(pillow);
          const pc = rectCenter(pillow.rect);
          const bc = rectCenter(bed.rect);
          head = longX ? { x: Math.sign(pc.x - bc.x) || 1, y: 0 } : { x: 0, y: Math.sign(pc.y - bc.y) || 1 };
        } else head = wallGap(bed.rect, ends[0], room) <= wallGap(bed.rect, ends[1], room) ? ends[0] : ends[1];
        const f = frameFromRect(bed.rect, neg(head));
        // A window right behind the headboard limits its height to the sill.
        const behind = windowSpansBehind(plan, f, wallGap(bed.rect, head, room));
        const sill = Math.min(
          ...windowsOf(plan)
            .filter((w) => behind.length && w.roomId === room.id)
            .map((w) => w.sill),
          Infinity,
        );
        const headboardMax = behind.length ? Math.min(F.bed.headboard, sill - F.bed.gapToWindow) : F.bed.headboard;
        place(ctx, {
          ...base('bed', f.w >= 1.3 ? 'Double bed' : 'Single bed', room, f, headboardMax),
          ...fromDxf(pillow ? [bed, pillow] : [bed]),
          backGap: wallGap(bed.rect, head, room),
          params: { double: f.w >= 1.3, pillowZone: pillow ? (longX ? rectW(pillow.rect) : rectH(pillow.rect)) : 0.4, headboardMax },
        });
        for (const s of free()) {
          if (maxDim(s.rect) > 0.65 || rectDist(s.rect, bed.rect) > 0.35) continue;
          used.add(s);
          const nf = frameFromRect(s.rect, f.front);
          place(ctx, { ...base('nightstand', 'Nightstand + lamp', room, nf, F.nightstand.height), ...fromDxf([s]), params: { lamp: true } });
          ctx.lights.push({ kind: 'tableLamp', roomId: room.id, position: nf.center, height: F.nightstand.height + 0.42 });
        }
      }
      for (const s of free()) {
        const back = backOf(s.rect, room);
        const depth = minDim(s.rect);
        if (depth < 0.4 || depth > 0.8 || back.gap > 0.2) continue;
        const f = frameFromRect(s.rect, neg(back.dir));
        const underWindow = windowSpansBehind(plan, f, back.gap).some(([a, b]) => Math.min(b, f.w / 2) - Math.max(a, -f.w / 2) > 0.1);
        used.add(s);
        if (underWindow || maxDim(s.rect) < 0.8) {
          place(ctx, { ...base('desk', 'Desk', room, f, F.desk.height), ...fromDxf([s]), backGap: back.gap });
          desks.push(f);
        } else {
          place(ctx, { ...base('wardrobe', 'Wardrobe', room, f, Math.min(F.wardrobe.height, CONFIG.heights.ceiling - 0.1)), ...fromDxf([s]), backGap: back.gap });
        }
      }
      // Desk chairs last, once every piece of the room is known: in front of the desk, shifted
      // sideways if needed so the chair clears wardrobes, beds and door swings.
      for (const f of desks) {
        const taken = ctx.out.filter((p) => p.roomId === room.id && p.type !== 'desk' && p.type !== 'rug').map((p) => frameRect(p.frame));
        taken.push(...swingRects(plan));
        for (const shift of [0, 0.2, -0.2, 0.35, -0.35, 0.5, -0.5]) {
          if (Math.abs(shift) > f.w / 2) continue;
          const chair = frameAt(toPlan(f, shift, f.d / 2 + 0.28), neg(f.front), 0.5, 0.5);
          const r = frameRect(chair);
          const inside = [
            { x: r.x0, y: r.y0 },
            { x: r.x1, y: r.y1 },
            { x: r.x0, y: r.y1 },
            { x: r.x1, y: r.y0 },
          ].every((p) => pointInPoly(p, room.poly));
          if (!inside || taken.some((t) => overlaps(t, r, 0.02))) continue;
          place(ctx, base('deskChair', 'Desk chair', room, chair, 0.95));
          break;
        }
      }
    }

    // --- bathroom: bathtub, vanity (+ mirror), WC cistern -----------------------------------
    if (room.type === 'bathroom') {
      for (const s of free()) {
        const back = backOf(s.rect, room);
        if (minDim(s.rect) >= 0.65 && minDim(s.rect) <= 0.95 && maxDim(s.rect) >= 1.4) {
          used.add(s);
          place(ctx, { ...base('bathtub', 'Bathtub', room, frameFromRect(s.rect, neg(back.dir)), F.bathtub.height), ...fromDxf([s]), backGap: back.gap });
        }
      }
      for (const e of ellipses.filter((x) => roomOfSrc.get(x) === room)) {
        const tank = free().find((s) => rectArea(s.rect) < 0.15 && dist(rectCenter(s.rect), e.center) < 0.6);
        used.add(e);
        const er = e.rect;
        let r: Rect = er;
        let front: Vec2;
        if (tank) {
          used.add(tank);
          r = { x0: Math.min(er.x0, tank.rect.x0), y0: Math.min(er.y0, tank.rect.y0), x1: Math.max(er.x1, tank.rect.x1), y1: Math.max(er.y1, tank.rect.y1) };
          const d = sub(e.center, rectCenter(tank.rect));
          front = Math.abs(d.x) > Math.abs(d.y) ? { x: Math.sign(d.x), y: 0 } : { x: 0, y: Math.sign(d.y) };
        } else front = neg(backOf(er, room, false).dir);
        place(ctx, { ...base('wc', 'WC', room, frameFromRect(r, front), F.wc.tank), ...fromDxf(tank ? [e, tank] : [e]) });
      }
      for (const s of free()) {
        const back = backOf(s.rect, room);
        if (minDim(s.rect) >= 0.3 && minDim(s.rect) <= 0.65 && maxDim(s.rect) <= 1.3 && back.gap <= 0.15) {
          used.add(s);
          place(ctx, { ...base('vanity', 'Vanity + mirror', room, frameFromRect(s.rect, neg(back.dir)), F.vanity.height), ...fromDxf([s]), backGap: back.gap });
        }
      }
    }

    // --- hall: shoe cabinet -----------------------------------------------------------------
    if (room.type === 'hall') {
      for (const s of free()) {
        const back = backOf(s.rect, room);
        if (minDim(s.rect) <= 0.5 && back.gap <= 0.15) {
          used.add(s);
          place(ctx, { ...base('shoeCabinet', 'Shoe cabinet + mirror', room, frameFromRect(s.rect, neg(back.dir)), F.shoeCabinet.height), ...fromDxf([s]), backGap: back.gap });
        }
      }
    }

    for (const s of free()) unclassified.push({ source: s, reason: `no furniture rule matched in ${room.name} (${fmt(rectW(s.rect))} × ${fmt(rectH(s.rect))} m)` });
  }
  for (const s of [...circles, ...ellipses]) if (!used.has(s)) unclassified.push({ source: s, reason: `${s.shape} outside any counter / bathroom` });

  clearDoorways(ctx);
  extras(ctx);
  return { placements: ctx.out, unclassified, lights: ctx.lights, warnings: ctx.warnings };
}

// ---------------------------------------------------------------------------------------------
// Extras
// ---------------------------------------------------------------------------------------------

/**
 * Pieces drawn in a door's swing or right in front of a doorway are slid along their wall to
 * the nearest free spot (a bed moves together with its nightstands). If there is none, the
 * piece stays where the DXF has it and a warning is logged.
 */
function clearDoorways(ctx: Ctx): void {
  const { plan } = ctx;
  const zones = doorZones(plan);
  const floorItem = (p: Placement): boolean => p.collide && p.elevation < 0.5;
  const blocks = (r: Rect): boolean => zones.some((z) => zoneOverlap(r, z) > CONFIG.furniture.audit.overlapArea);
  const moved = new Set<Placement>();
  for (const p of ctx.out) {
    if (!floorItem(p) || moved.has(p) || !blocks(frameRect(p.frame))) continue;
    const room = plan.rooms.find((r) => r.id === p.roomId);
    if (!room) continue;
    // Group: a bed and the nightstands right beside it move together.
    const near = (q: Placement) => rectDist(frameRect(q.frame), frameRect(p.frame)) < 0.35;
    const group =
      p.type === 'bed' || p.type === 'nightstand'
        ? ctx.out.filter(
            (q) =>
              (q.type === 'bed' || q.type === 'nightstand') &&
              q.roomId === p.roomId &&
              (q === p || near(q) || ctx.out.some((b) => b.type === 'bed' && near(b) && rectDist(frameRect(q.frame), frameRect(b.frame)) < 0.35)),
          )
        : [p];
    const others = ctx.out.filter((q) => !group.includes(q) && floorItem(q) && q.roomId === p.roomId).map((q) => frameRect(q.frame));
    const axis = (group.find((q) => q.type === 'bed') ?? p).frame.xAxis;
    let best: number | null = null;
    for (let i = 1; i <= 24 && best === null; i++) {
      for (const s of [i * 0.05, -i * 0.05]) {
        const rects = group.map((q) => frameRect({ ...q.frame, center: add(q.frame.center, scale(axis, s)) }));
        const inside = rects.every((r) =>
          [
            { x: r.x0 + 0.005, y: r.y0 + 0.005 },
            { x: r.x1 - 0.005, y: r.y1 - 0.005 },
            { x: r.x0 + 0.005, y: r.y1 - 0.005 },
            { x: r.x1 - 0.005, y: r.y0 + 0.005 },
          ].every((c) => pointInPoly(c, room.poly)),
        );
        if (inside && !rects.some(blocks) && !rects.some((r) => others.some((o) => overlaps(o, r, 0.01)))) {
          best = s;
          break;
        }
      }
    }
    if (best === null) {
      ctx.warnings.push(`${p.label} (${p.id}) stands in a doorway or door swing and there is no free spot along its wall — left as drawn.`);
      continue;
    }
    for (const q of group) {
      const old = q.frame.center;
      q.frame = { ...q.frame, center: add(old, scale(axis, best)) };
      for (const l of ctx.lights) if (dist(l.position, old) < 1e-6) l.position = q.frame.center;
      moved.add(q);
    }
    ctx.warnings.push(`${group.map((q) => `${q.label} (${q.id})`).join(' + ')} moved ${Math.abs(best).toFixed(2)} m along the wall to clear a doorway.`);
  }
}

function extras(ctx: Ctx): void {
  const { plan } = ctx;
  const F = CONFIG.furniture;
  const occ = new Occupancy(plan);
  for (const p of ctx.out) occ.addPlacement(p);
  const room = (id: string | null): Room | undefined => plan.rooms.find((r) => r.id === id);
  const of = (t: FurnitureType): Placement[] => ctx.out.filter((p) => p.type === t);
  const put = (p: Omit<Placement, 'id'>): Placement => {
    const pl = place(ctx, p);
    if (pl.collide || pl.type === 'rug' || pl.type === 'curtain') occ.addPlacement(pl);
    return pl;
  };

  // Fridge at a free end of the counter run.
  const counters = of('counter');
  let fridgeDone = false;
  for (const c of counters) {
    if (fridgeDone) break;
    const r = room(c.roomId);
    for (const sign of [1, -1]) {
      const f = c.frame;
      const fw = F.fridge.width;
      const centerX = sign * (f.w / 2 + fw / 2 + 0.01);
      const cand = frameAt(toPlan(f, centerX, -f.d / 2 + F.fridge.depth / 2), f.front, fw, F.fridge.depth);
      const cr = frameRect(cand);
      if (counters.some((o) => o !== c && overlaps(frameRect(o.frame), cr, -0.01))) continue;
      if (!occ.free(cr, r, 0)) continue;
      put({ ...base('fridge', 'Fridge (openable)', r, cand, F.fridge.height), backGap: c.backGap, params: { hinge: sign as 1 | -1 } });
      fridgeDone = true;
      break;
    }
  }
  if (counters.length && !fridgeDone) ctx.warnings.push('No free spot for a fridge at the end of the counter run.');

  // Island: bar stools on the seating side + pendants.
  for (const isl of of('island')) {
    const f = isl.frame;
    const n = Math.max(2, Math.min(4, Math.floor(f.w / F.barStool.spacing)));
    for (let i = 0; i < n; i++) {
      const x = -f.w / 2 + (f.w * (i + 0.5)) / n;
      put(base('barStool', 'Bar stool', room(isl.roomId), frameAt(toPlan(f, x, f.d / 2 + F.barStool.offset), neg(f.front), 0.4, 0.4), F.barStool.seat + 0.1));
    }
    pendants(ctx, isl, 'Pendant (island)');
  }
  for (const t of of('diningTable')) pendants(ctx, t, 'Pendant (dining)');

  // Living room: rug under the coffee table, floor lamp beside the sofa arm, plants, art.
  for (const ct of of('coffeeTable')) {
    const f = ct.frame;
    put({ ...base('rug', 'Rug', room(ct.roomId), frameAt(f.center, f.front, f.w + 1.3, f.d + 1.0), F.rugThickness), collide: false, params: { variant: 0 } });
  }
  for (const s of of('sofa')) {
    const ends = s.params.ends;
    if (!ends) continue;
    const sign = ends.maxX === 'arm' ? 1 : ends.minX === 'arm' ? -1 : 0;
    if (!sign) continue;
    const f = s.frame;
    const cand = frameAt(toPlan(f, sign * (f.w / 2 + 0.3), -f.d / 2 + 0.3), f.front, 0.4, 0.4);
    if (!occ.free(frameRect(cand), room(s.roomId), 0.02)) continue;
    put(base('floorLamp', 'Floor lamp', room(s.roomId), cand, 1.6));
    ctx.lights.push({ kind: 'floorLamp', roomId: s.roomId, position: cand.center, height: 1.5 });
    break;
  }

  // Bedrooms: rug at the foot / side of the bed.
  for (const b of of('bed')) {
    const f = b.frame;
    const r = room(b.roomId);
    const foot = frameAt(toPlan(f, 0, f.d * 0.18), f.front, f.w + 0.9, f.d * 0.75);
    if (f.w >= 1.3) put({ ...base('rug', 'Rug', r, foot, F.rugThickness), collide: false, params: { variant: 1 } });
    else {
      for (const sign of [1, -1]) {
        const side = frameAt(toPlan(f, sign * (f.w / 2 + 0.45), 0.1), f.front, 0.8, 1.4);
        if (occ.free(frameRect(side), r, 0, false)) {
          put({ ...base('rug', 'Rug', r, side, F.rugThickness), collide: false, params: { variant: 2 } });
          break;
        }
      }
    }
  }

  // Curtains on living-room and bedroom windows (short when furniture stands in front).
  for (const w of windowsOf(plan)) {
    const r = room(w.roomId);
    if (!r || !(r.type === 'living' || r.type === 'bedroom')) continue;
    const g = w.gap;
    const mid = add(g.origin, scale(g.u, g.width / 2));
    const facePoint = add(mid, scale(g.v, w.interiorSign === 1 ? g.depth : 0));
    const inward = scale(g.v, w.interiorSign);
    if (plan.kitchenSplit && plan.kitchenSplit.roomId === r.id && ((plan.kitchenSplit.axis === 'x' ? mid.x : mid.y) - plan.kitchenSplit.value) * plan.kitchenSplit.kitchenSide > 0)
      continue;
    const C = F.curtain;
    const f = frameAt(add(facePoint, scale(inward, C.offset)), inward, g.width + 2 * C.beyond, 0.12);
    const panelRects = [-1, 1].map((s) => frameRect(frameAt(toPlan(f, s * (g.width / 2 + C.beyond - C.panelWidth / 2), 0), inward, C.panelWidth, 0.3)));
    const blocked = ctx.out.some((p) => p.collide && p.type !== 'curtain' && panelRects.some((pr) => overlaps(frameRect(p.frame), pr, -0.01)));
    put({
      ...base('curtain', 'Curtains', r, f, w.head + C.above),
      collide: false,
      params: { windowWidth: g.width, bottom: blocked ? w.sill - 0.06 : 0.03, rod: w.head + C.above },
    });
  }

  // Art: on the longest free wall of living rooms, bedrooms and the hall.
  const wallBlockers = ctx.out.filter((p) => ['wardrobe', 'fridge', 'counter', 'tvUnit', 'shoeCabinet', 'vanity', 'curtain', 'coatRack'].includes(p.type) || p.height > 1.2);
  let artSeed = 0;
  for (const r of plan.rooms) {
    if (r.exterior || !(r.type === 'living' || r.type === 'bedroom' || r.type === 'hall')) continue;
    // In an open-plan living room keep only the living side of each wall stretch.
    const ks = plan.kitchenSplit && plan.kitchenSplit.roomId === r.id ? plan.kitchenSplit : null;
    const spans = freeWallSpans(plan, r, wallBlockers, F.art.minSegment)
      .map((s): WallSpan | null => {
        if (!ks) return s;
        const k = (p: Vec2): number => ((ks.axis === 'x' ? p.x : p.y) - ks.value) * ks.kitchenSide;
        const ka = k(s.a);
        const kb = k(s.b);
        if (ka >= 0 && kb >= 0) return null;
        if (ka < 0 && kb < 0) return s;
        const t = ka / (ka - kb);
        const m = add(s.a, scale(sub(s.b, s.a), t));
        const cut = ka < 0 ? { ...s, b: m } : { ...s, a: m };
        return { ...cut, length: dist(cut.a, cut.b) };
      })
      .filter((s): s is WallSpan => s !== null && s.length >= F.art.minSegment)
      .sort((x, y) => y.length - x.length);
    const count = r.type === 'living' ? 2 : 1;
    for (const s of spans.slice(0, count)) {
      const width = Math.min(F.art.maxWidth, s.length * 0.55);
      const centre = add(add(s.a, scale(sub(s.b, s.a), 0.5)), scale(s.inward, 0.02));
      put({
        ...base('art', 'Wall art', r, frameAt(centre, s.inward, width, 0.04), Math.min(0.85, width * 0.72)),
        elevation: F.art.centre,
        collide: false,
        params: { variant: artSeed++ },
      });
    }
  }

  // Bathroom: towel rail on the longest free wall, bath mat in front of the tub.
  for (const r of plan.rooms.filter((x) => x.type === 'bathroom')) {
    const inRoom = ctx.out.filter((p) => p.roomId === r.id);
    const span = freeWallSpans(plan, r, inRoom, 0.7)[0];
    if (span) {
      const centre = add(add(span.a, scale(sub(span.b, span.a), 0.5)), scale(span.inward, 0.06));
      put({ ...base('towelRail', 'Towel rail + towels', r, frameAt(centre, span.inward, 0.6, 0.1), 0.5), elevation: 0.75, collide: false });
    }
    for (const t of inRoom.filter((p) => p.type === 'bathtub')) {
      const mat = frameAt(toPlan(t.frame, 0, t.frame.d / 2 + 0.3), t.frame.front, 0.8, 0.5);
      if (occ.free(frameRect(mat), r, -0.01, false)) put({ ...base('rug', 'Bath mat', r, mat, F.rugThickness), collide: false, params: { variant: 3 } });
    }
  }

  // Hall: door mat inside the entrance, coat rack near it, runner along the corridor.
  for (const d of doorsOf(plan).filter((x) => x.doorType === 'entrance')) {
    const g = d.gap;
    const inward = scale(g.v, d.interiorSign);
    const face = add(add(g.origin, scale(g.u, g.width / 2)), scale(g.v, d.interiorSign === 1 ? g.depth : 0));
    const r = roomAt(plan, add(face, scale(inward, 0.3)));
    put({ ...base('rug', 'Door mat', r, frameAt(add(face, scale(inward, 0.38)), inward, Math.min(0.9, g.width), 0.55), 0.008), collide: false, params: { variant: 4 } });
    if (r) {
      const spans = freeWallSpans(
        plan,
        r,
        ctx.out.filter((p) => p.roomId === r.id && p.type !== 'rug'),
        0.7,
      )
        .filter((s) => dist(add(s.a, scale(sub(s.b, s.a), 0.5)), face) < 2.2)
        .sort((a, b) => dist(add(a.a, scale(sub(a.b, a.a), 0.5)), face) - dist(add(b.a, scale(sub(b.b, b.a), 0.5)), face));
      const s = spans[0];
      if (s) {
        const w = Math.min(0.9, s.length - 0.1);
        const centre = add(add(s.a, scale(sub(s.b, s.a), 0.5)), scale(s.inward, 0.03));
        put({ ...base('coatRack', 'Coat rack', r, frameAt(centre, s.inward, w, 0.06), 0.9), elevation: 1.0, collide: false });
      }
      // Runner along the longest straight stretch of the hall, clear of door swings.
      const strip = hallRunner(r, occ);
      if (strip) put({ ...base('rug', 'Hall runner', r, strip, F.rugThickness), collide: false, params: { variant: 5 } });
    }
  }

  // Plants: free corners / piers (prefer next to windows), not in the kitchen zone.
  for (const r of plan.rooms) {
    if (r.exterior) continue;
    const count = r.type === 'living' ? F.plant.perLiving : r.type === 'bedroom' ? F.plant.perBedroom : 0;
    if (!count) continue;
    const spots = plantSpots(plan, r, occ);
    const chosen: Vec2[] = [];
    for (const s of spots) {
      if (chosen.length >= count) break;
      if (chosen.some((c) => dist(c, s) < 1.5)) continue;
      chosen.push(s);
      const cl = F.plant.clearance;
      put(base('plant', 'Plant', r, frameAt(s, { x: 0, y: 1 }, cl * 1.3, cl * 1.3), 1.3 + 0.2 * (chosen.length % 2)));
    }
  }

  // Balcony: bistro table + 2 chairs at the end away from the door, planters along the rail.
  if (plan.balcony?.roomId) {
    const r = room(plan.balcony.roomId);
    const deck = plan.balcony.deck.outer;
    const b = { x0: Math.min(...deck.map((p) => p.x)), y0: Math.min(...deck.map((p) => p.y)), x1: Math.max(...deck.map((p) => p.x)), y1: Math.max(...deck.map((p) => p.y)) };
    const door = doorsOf(plan).find((d) => d.doorType === 'balcony');
    const longX = b.x1 - b.x0 >= b.y1 - b.y0;
    const doorAt = door ? (longX ? door.gap.center.x : door.gap.center.y) : longX ? b.x1 : b.y1;
    const lo = longX ? b.x0 : b.y0;
    const hi = longX ? b.x1 : b.y1;
    const farEnd = Math.abs(doorAt - lo) > Math.abs(hi - doorAt) ? lo + 0.95 : hi - 0.95;
    const mid = longX ? (b.y0 + b.y1) / 2 : (b.x0 + b.x1) / 2;
    const tc = longX ? { x: farEnd, y: mid } : { x: mid, y: farEnd };
    const across: Vec2 = longX ? { x: 1, y: 0 } : { x: 0, y: 1 };
    put(base('balconyTable', 'Balcony table', r, frameAt(tc, { x: 0, y: 1 }, 0.62, 0.62), 0.74));
    for (const s of [-1, 1]) {
      const c = add(tc, scale(across, s * 0.55));
      put(base('balconyChair', 'Balcony chair', r, frameAt(c, scale(across, -s), 0.45, 0.48), 0.82));
    }
    // Planters against the outer railing, spread over the free middle.
    const railSide: Vec2 = longX ? { x: 0, y: (b.y0 + b.y1) / 2 < 0 ? -1 : 1 } : { x: -1, y: 0 };
    const railCoord = longX ? (railSide.y < 0 ? b.y0 : b.y1) : b.x0;
    const placed: number[] = [];
    for (let t = lo + 0.5; t <= hi - 0.5; t += 0.2) {
      if (placed.length >= 2) break;
      if (placed.some((p) => Math.abs(p - t) < 1.6)) continue;
      const c = longX ? { x: t, y: railCoord - railSide.y * 0.18 } : { x: railCoord + 0.18, y: t };
      const f = frameAt(c, neg(railSide), 0.85, 0.28);
      if (!occ.free(frameRect(f), r, 0.15)) continue;
      put(base('planter', 'Planter', r, f, 0.75));
      placed.push(t);
    }
  }
}

function pendants(ctx: Ctx, over: Placement, label: string): void {
  const F = CONFIG.furniture.pendant;
  const f = over.frame;
  const n = Math.max(1, Math.min(F.maxPerTable, Math.round(f.w / F.spacing)));
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : -f.w / 2 + (f.w * (i + 0.5)) / n;
    const c = toPlan(f, x, 0);
    place(ctx, {
      ...base(
        'pendant',
        label,
        ctx.plan.rooms.find((r) => r.id === over.roomId),
        frameAt(c, f.front, 0.32, 0.32),
        CONFIG.heights.ceiling - F.bottom,
      ),
      elevation: F.bottom,
      collide: false,
      params: { dropTo: F.bottom },
    });
    ctx.lights.push({ kind: 'pendant', roomId: over.roomId, position: c, height: F.bottom + 0.05 });
  }
}

/** Corners and wall piers with room for a plant pot. */
function plantSpots(plan: PlanModel, r: Room, occ: Occupancy): Vec2[] {
  const cl = CONFIG.furniture.plant.clearance;
  const split = plan.kitchenSplit;
  const kitchen = (p: Vec2): boolean => !!split && split.roomId === r.id && ((split.axis === 'x' ? p.x : p.y) - split.value) * split.kitchenSide > -0.6;
  const scored: { p: Vec2; score: number }[] = [];
  const ring = r.poly.outer;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const len = dist(a, b);
    const t = scale(sub(b, a), 1 / len);
    const inward = perpLeft(t);
    for (let s = cl; s <= len - cl + 1e-6; s += 0.1) {
      const p = add(add(a, scale(t, s)), scale(inward, cl + 0.03));
      if (kitchen(p)) continue;
      const box = { x0: p.x - cl, y0: p.y - cl, x1: p.x + cl, y1: p.y + cl };
      if (!occ.free(box, r, 0.08)) continue;
      const corner = Math.min(s, len - s) < cl + 0.15 ? 2 : 0;
      const nearWindow = plan.openings.some((o) => o.kind === 'window' && dist(o.gap.center, p) < 1.2) ? 1 : 0;
      scored.push({ p, score: corner + nearWindow });
    }
  }
  return scored.sort((x, y) => y.score - x.score).map((x) => x.p);
}

/** A 0.7 m wide runner along the longest free stretch of a hall. */
function hallRunner(r: Room, occ: Occupancy): ItemFrame | null {
  let best: ItemFrame | null = null;
  const ring = r.poly.outer;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const len = dist(a, b);
    if (len < 2) continue;
    const t = scale(sub(b, a), 1 / len);
    const inward = perpLeft(t);
    // Centre line of the corridor: halfway to the opposite wall.
    let width = 0;
    for (let w = 0.3; w < 3; w += 0.05) {
      if (!pointInPoly(add(add(a, scale(t, len / 2)), scale(inward, w)), r.poly)) break;
      width = w;
    }
    if (width < 0.9 || width > 1.8) continue;
    for (let s0 = 0.3; s0 < len; s0 += 0.25) {
      for (let s1 = len - 0.3; s1 - s0 >= 1.5; s1 -= 0.25) {
        const c = add(add(a, scale(t, (s0 + s1) / 2)), scale(inward, width / 2));
        const f = frameAt(c, inward, s1 - s0, 0.7);
        if (!occ.free(frameRect(f), r, 0.05, false)) continue;
        if (!best || f.w > best.w) best = f;
        break;
      }
    }
  }
  return best;
}
