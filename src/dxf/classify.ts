/**
 * Semantic classification of the normalised DXF entities. Every entity ends up with a role;
 * whatever matches no rule is listed in `unclassified` (logged + drawn red in the dollhouse).
 */
import { CONFIG } from '../config';
import {
  angleDiff,
  angleOf,
  cleanRing,
  dist,
  distPointSegment,
  isAxisRect,
  rectCenter,
  rectH,
  rectIoU,
  rectW,
  ringBBox,
  sub,
  wrapAngle,
  type Rect,
  type Ring,
  type Vec2,
} from '../plan/geom';
import type { DxfArc, DxfCircle, DxfEllipse, DxfEntity, DxfHatch, DxfLine, DxfPolyline, DxfText } from './entities';

export type EntityRole =
  | 'wall'
  | 'column'
  | 'column-fill'
  | 'wall-fill'
  | 'wall-hatch-2d'
  | 'door-arc'
  | 'door-leaf'
  | 'window-line'
  | 'furniture'
  | 'room-name'
  | 'room-area'
  | 'entrance-label'
  | 'level-mark'
  | 'annotation-text'
  | 'balcony-line'
  | 'axis-line'
  | 'axis-bubble'
  | 'axis-label'
  | 'section-line'
  | 'section-mark'
  | 'north-arrow'
  | 'dimension'
  | 'title-block'
  | 'unclassified';

/** Roles that exist only in 2D and are intentionally not built in 3D. */
export const IGNORED_ROLES: ReadonlySet<EntityRole> = new Set<EntityRole>([
  'wall-hatch-2d',
  'column-fill',
  'wall-fill',
  'axis-line',
  'axis-bubble',
  'axis-label',
  'section-line',
  'section-mark',
  'dimension',
  'title-block',
  'level-mark',
]);

export interface WallSource {
  handle: string;
  ring: Ring;
}
export interface ColumnSource {
  handle: string;
  ring: Ring;
  rect: Rect;
  center: Vec2;
  size: number;
  fillHandles: string[];
  /** Grid reference such as "B2" when the column sits on two axes. */
  gridRef?: string;
}
export interface DoorSymbol {
  arc: DxfArc;
  leaf: DxfLine;
  hinge: Vec2;
  radius: number;
  /** Plan angle of the closed leaf (along the wall). */
  closedAngle: number;
  /** Plan angle of the fully open leaf (as drawn). */
  openAngle: number;
  /** Signed swing from closed to open (+ = counter-clockwise). */
  sweep: number;
}
export interface WindowSymbol {
  handles: string[];
  lines: DxfLine[];
  rect: Rect;
  /** True when the window runs along the x axis (wall parallel to x). */
  alongX: boolean;
  /** Offsets (from the rect min across the wall) of the interior parallel lines, e.g. the glass line. */
  innerOffsets: number[];
}
export type FurnitureShape = 'rect' | 'polygon' | 'circle' | 'ellipse';
export interface FurnitureSource {
  handle: string;
  shape: FurnitureShape;
  ring: Ring;
  rect: Rect;
  center: Vec2;
  radius?: number;
  ellipse?: { majorAxis: Vec2; ratio: number };
}
export interface RoomText {
  name: DxfText;
  area?: DxfText;
  areaValue?: number;
}
export interface AxisSource {
  line: DxfLine;
  label?: string;
  bubble?: DxfCircle;
}
export interface NorthArrow {
  center: Vec2;
  /** Unit vector pointing north in plan coordinates. */
  direction: Vec2;
  handles: string[];
}
export interface SectionMark {
  a: Vec2;
  b: Vec2;
  label: string;
}
export interface Unclassified {
  entity: DxfEntity;
  reason: string;
}

export interface Classification {
  roles: Map<string, { entity: DxfEntity; role: EntityRole; note?: string }>;
  walls: WallSource[];
  columns: ColumnSource[];
  doors: DoorSymbol[];
  windows: WindowSymbol[];
  furniture: FurnitureSource[];
  roomTexts: RoomText[];
  entranceLabels: DxfText[];
  levelMarks: DxfText[];
  balconyLines: DxfPolyline[];
  axes: AxisSource[];
  northArrow: NorthArrow | null;
  sections: SectionMark[];
  titleTexts: string[];
  unclassified: Unclassified[];
  /** Per layer / type / role counts for the report. */
  summary: { layer: string; type: string; role: EntityRole; count: number }[];
}

type LayerRole = keyof typeof CONFIG.dxf.layers;

function layerRoleOf(layer: string): LayerRole | null {
  const up = layer.toUpperCase();
  for (const [role, names] of Object.entries(CONFIG.dxf.layers) as [LayerRole, string[]][]) {
    if (names.some((n) => n.toUpperCase() === up)) return role;
  }
  return null;
}

const turkishUpper = (s: string): string => s.toLocaleUpperCase('tr-TR');

/** Closed ring of a polyline (handles closed flag and an explicit repeated end point). */
function closedRing(p: DxfPolyline): Ring | null {
  const pts = p.points;
  if (pts.length < 3) return null;
  const explicitClose = dist(pts[0], pts[pts.length - 1]) < 1e-6;
  if (!p.closed && !explicitClose) return null;
  const ring = cleanRing(pts);
  return ring.length >= 3 ? ring : null;
}

export function classify(entities: DxfEntity[]): Classification {
  const tol = CONFIG.tolerance.point;
  const C = CONFIG.classify;
  const roles: Classification['roles'] = new Map();
  const unclassified: Unclassified[] = [];
  const assign = (e: DxfEntity, role: EntityRole, note?: string): void => {
    roles.set(e.handle || `${e.layer}:${e.dxfType}:${roles.size}`, { entity: e, role, note });
  };
  const reject = (e: DxfEntity, reason: string): void => {
    assign(e, 'unclassified', reason);
    unclassified.push({ entity: e, reason });
  };

  const byRole = new Map<LayerRole | 'unknown', DxfEntity[]>();
  for (const e of entities) {
    const r = layerRoleOf(e.layer) ?? 'unknown';
    const list = byRole.get(r) ?? [];
    list.push(e);
    byRole.set(r, list);
  }
  const on = (r: LayerRole): DxfEntity[] => byRole.get(r) ?? [];

  // ---- walls & columns -------------------------------------------------------------------
  // Small closed squares are column *candidates*; they are confirmed below when they carry a
  // solid fill or sit on an axis intersection (a square wall pier between two openings is not
  // a column).
  const walls: WallSource[] = [];
  const columns: ColumnSource[] = [];
  const candidates: { entity: DxfPolyline; col: ColumnSource }[] = [];
  const wallHatches: DxfHatch[] = [];
  for (const e of on('walls')) {
    if (e.kind === 'polyline') {
      const ring = closedRing(e);
      if (!ring) {
        reject(e, 'open polyline on the wall layer (walls must be closed footprints)');
        continue;
      }
      const bb = ringBBox(ring);
      const w = rectW(bb);
      const h = rectH(bb);
      const square = isAxisRect(ring) && Math.abs(w - h) <= C.columnSquareTolerance && w >= C.columnMinSize && w <= C.columnMaxSize;
      if (square) candidates.push({ entity: e, col: { handle: e.handle, ring, rect: bb, center: rectCenter(bb), size: (w + h) / 2, fillHandles: [] } });
      else {
        walls.push({ handle: e.handle, ring });
        assign(e, 'wall');
      }
    } else if (e.kind === 'hatch') {
      wallHatches.push(e);
    } else {
      reject(e, `${e.dxfType} on the wall layer has no 3D meaning`);
    }
  }
  const unmatchedWallHatches: DxfHatch[] = [];
  for (const h of wallHatches) {
    const bb = h.loops.length ? ringBBox(h.loops.flat()) : null;
    const cand = bb && h.solid ? candidates.find((c) => rectIoU(c.col.rect, bb) > 0.9) : undefined;
    if (cand) {
      cand.col.fillHandles.push(h.handle);
      assign(h, 'column-fill', `fill of column ${cand.col.handle}`);
    } else unmatchedWallHatches.push(h);
  }
  for (const e of on('wallHatch')) assign(e, 'wall-hatch-2d', 'section hatch, 2D only');

  // ---- doors -----------------------------------------------------------------------------
  const doors: DoorSymbol[] = [];
  const doorArcs = on('doors').filter((e): e is DxfArc => e.kind === 'arc');
  const doorLines = on('doors').filter((e): e is DxfLine => e.kind === 'line');
  const usedLines = new Set<string>();
  const angTol = (CONFIG.tolerance.angleDeg * Math.PI) / 180;
  for (const arc of doorArcs) {
    let best: { line: DxfLine; err: number; tip: Vec2 } | null = null;
    for (const line of doorLines) {
      if (usedLines.has(line.handle)) continue;
      for (const [hingeEnd, tip] of [
        [line.a, line.b],
        [line.b, line.a],
      ] as const) {
        const dHinge = dist(hingeEnd, arc.center);
        if (dHinge > tol) continue;
        const len = dist(hingeEnd, tip);
        if (Math.abs(len - arc.radius) > arc.radius * CONFIG.tolerance.radiusRel) continue;
        const a = angleOf(sub(tip, arc.center));
        const err = Math.min(angleDiff(a, arc.startAngle), angleDiff(a, arc.endAngle));
        if (err > angTol) continue;
        if (!best || err + dHinge < best.err) best = { line, err: err + dHinge, tip };
      }
    }
    if (!best) {
      reject(arc, 'door arc without a matching leaf line (cannot tell the closed side)');
      continue;
    }
    usedLines.add(best.line.handle);
    const leafAngle = angleOf(sub(best.tip, arc.center));
    const openAtStart = angleDiff(leafAngle, arc.startAngle) <= angleDiff(leafAngle, arc.endAngle);
    let span = arc.endAngle - arc.startAngle;
    while (span <= 0) span += 2 * Math.PI;
    const closedAngle = wrapAngle(openAtStart ? arc.endAngle : arc.startAngle);
    const openAngle = wrapAngle(openAtStart ? arc.startAngle : arc.endAngle);
    doors.push({ arc, leaf: best.line, hinge: arc.center, radius: arc.radius, closedAngle, openAngle, sweep: openAtStart ? -span : span });
    assign(arc, 'door-arc');
    assign(best.line, 'door-leaf');
  }
  for (const e of on('doors')) {
    if (roles.has(e.handle)) continue;
    reject(e, e.kind === 'line' ? 'door line without a matching swing arc' : `${e.dxfType} on the door layer has no rule`);
  }

  // ---- windows ---------------------------------------------------------------------------
  const windows: WindowSymbol[] = [];
  const winLines = on('windows').filter((e): e is DxfLine => e.kind === 'line');
  const parent = winLines.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const touches = (p: DxfLine, q: DxfLine): boolean =>
    [p.a, p.b].some((pt) => distPointSegment(pt, q.a, q.b) <= tol) || [q.a, q.b].some((pt) => distPointSegment(pt, p.a, p.b) <= tol);
  for (let i = 0; i < winLines.length; i++) {
    for (let j = i + 1; j < winLines.length; j++) if (touches(winLines[i], winLines[j])) parent[find(i)] = find(j);
  }
  const groups = new Map<number, DxfLine[]>();
  winLines.forEach((l, i) => {
    const g = groups.get(find(i)) ?? [];
    g.push(l);
    groups.set(find(i), g);
  });
  for (const lines of groups.values()) {
    const rect = ringBBox(lines.flatMap((l) => [l.a, l.b]));
    const alongX = rectW(rect) >= rectH(rect);
    const parallel = lines.filter((l) => (alongX ? Math.abs(l.a.y - l.b.y) < 1e-6 : Math.abs(l.a.x - l.b.x) < 1e-6));
    if (lines.length < 2 || parallel.length < 2 || Math.min(rectW(rect), rectH(rect)) < 0.03) {
      for (const l of lines) reject(l, 'window line group without two parallel lines spanning an opening');
      continue;
    }
    const depth = alongX ? rectH(rect) : rectW(rect);
    const innerOffsets = parallel
      .map((l) => (alongX ? l.a.y - rect.y0 : l.a.x - rect.x0))
      .filter((o) => o > tol && o < depth - tol)
      .sort((a, b) => a - b);
    windows.push({ handles: lines.map((l) => l.handle), lines, rect, alongX, innerOffsets });
    for (const l of lines) assign(l, 'window-line');
  }
  for (const e of on('windows')) if (!roles.has(e.handle)) reject(e, `${e.dxfType} on the window layer has no rule`);

  // ---- furniture -------------------------------------------------------------------------
  const furniture: FurnitureSource[] = [];
  for (const e of on('furniture')) {
    if (e.kind === 'polyline') {
      const ring = closedRing(e);
      if (!ring) {
        reject(e, 'open polyline on the furniture layer');
        continue;
      }
      const rect = ringBBox(ring);
      furniture.push({ handle: e.handle, shape: isAxisRect(ring) ? 'rect' : 'polygon', ring, rect, center: rectCenter(rect) });
      assign(e, 'furniture');
    } else if (e.kind === 'circle') {
      const rect = { x0: e.center.x - e.radius, y0: e.center.y - e.radius, x1: e.center.x + e.radius, y1: e.center.y + e.radius };
      furniture.push({ handle: e.handle, shape: 'circle', ring: [], rect, center: e.center, radius: e.radius });
      assign(e, 'furniture');
    } else if (e.kind === 'ellipse') {
      const el = e as DxfEllipse;
      const a = Math.hypot(el.majorAxis.x, el.majorAxis.y);
      const b = a * el.ratio;
      const horiz = Math.abs(el.majorAxis.x) >= Math.abs(el.majorAxis.y);
      const rect = horiz
        ? { x0: el.center.x - a, y0: el.center.y - b, x1: el.center.x + a, y1: el.center.y + b }
        : { x0: el.center.x - b, y0: el.center.y - a, x1: el.center.x + b, y1: el.center.y + a };
      furniture.push({ handle: e.handle, shape: 'ellipse', ring: [], rect, center: el.center, ellipse: { majorAxis: el.majorAxis, ratio: el.ratio } });
      assign(e, 'furniture');
    } else {
      reject(e, `${e.dxfType} on the furniture layer is not a closed outline`);
    }
  }

  // ---- balcony ---------------------------------------------------------------------------
  const balconyLines: DxfPolyline[] = [];
  for (const e of on('balcony')) {
    if (e.kind === 'polyline' && e.points.length >= 2) {
      balconyLines.push(e);
      assign(e, 'balcony-line');
    } else reject(e, `${e.dxfType} on the balcony layer is not a polyline`);
  }

  // ---- axes, section marks, north arrow (axes + text layers) -----------------------------
  const axes: AxisSource[] = [];
  const sections: SectionMark[] = [];
  let northArrow: NorthArrow | null = null;
  const axisEntities = on('axes');
  const textEntities = on('text');
  const symbolCircles = [...axisEntities, ...textEntities].filter((e): e is DxfCircle => e.kind === 'circle');
  const allTexts = [...axisEntities, ...textEntities].filter((e): e is DxfText => e.kind === 'text');
  const textInCircle = (c: DxfCircle): DxfText | undefined => allTexts.find((t) => dist(t.position, c.center) <= c.radius * 0.8 && t.text.trim().length <= 3);

  // North arrow: a closed 3–4 vertex polyline inside a circle, a letter above it.
  for (const c of symbolCircles) {
    const tri = textEntities.find(
      (e): e is DxfPolyline => e.kind === 'polyline' && e.points.length >= 3 && e.points.length <= 4 && e.points.every((p) => dist(p, c.center) <= c.radius + tol),
    );
    if (!tri) continue;
    const tip = tri.points.reduce((a, b) => (dist(b, c.center) > dist(a, c.center) ? b : a));
    const d = sub(tip, c.center);
    const l = Math.hypot(d.x, d.y);
    if (l < 1e-6) continue;
    const handles = [c.handle, tri.handle];
    const fill = textEntities.find((e): e is DxfHatch => e.kind === 'hatch' && e.loops.flat().every((p) => dist(p, c.center) <= c.radius + tol));
    if (fill) handles.push(fill.handle);
    const letter = allTexts.find((t) => C.northLetters.includes(turkishUpper(t.text.trim())) && dist(t.position, c.center) <= c.radius * 2.2);
    if (letter) handles.push(letter.handle);
    northArrow = { center: c.center, direction: { x: d.x / l, y: d.y / l }, handles };
    for (const e of [c, tri, fill, letter]) if (e) assign(e, 'north-arrow');
    break;
  }

  // Straight axis-layer lines are grid axes; bubbles carry their labels.
  const straight = (e: DxfEntity): { a: Vec2; b: Vec2 } | null =>
    e.kind === 'line' ? { a: e.a, b: e.b } : e.kind === 'polyline' && !e.closed && e.points.length === 2 ? { a: e.points[0], b: e.points[1] } : null;
  const axisCandidates = axisEntities.filter((e) => straight(e) !== null);
  const bubbleOwners = new Map<string, DxfEntity>();
  for (const c of symbolCircles) {
    if (roles.has(c.handle)) continue;
    const t = textInCircle(c);
    if (!t) continue;
    // Which straight line ends next to this bubble?
    let owner: DxfEntity | null = null;
    let bestD = Infinity;
    for (const e of axisCandidates) {
      const s = straight(e)!;
      const d = Math.min(dist(s.a, c.center), dist(s.b, c.center));
      if (d <= c.radius + 0.6 && d < bestD) {
        bestD = d;
        owner = e;
      }
    }
    if (owner) bubbleOwners.set(c.handle, owner);
  }
  // A line whose two ends carry bubbles with the same letter is a section cut, not a grid axis.
  for (const e of axisCandidates) {
    const s = straight(e)!;
    const bubbles = symbolCircles.filter((c) => bubbleOwners.get(c.handle) === e);
    const labels = bubbles.map((c) => textInCircle(c)!.text.trim());
    const isSection = bubbles.length >= 2 && labels.every((l) => l === labels[0]) && (e.kind === 'polyline' || bubbles.some((c) => c.layer !== e.layer));
    if (isSection) {
      sections.push({ a: s.a, b: s.b, label: labels[0] });
      assign(e, 'section-line');
      for (const c of bubbles) {
        assign(c, 'section-mark');
        assign(textInCircle(c)!, 'section-mark');
      }
    } else if (e.kind === 'line') {
      const bubble = bubbles[0];
      axes.push({ line: e, label: bubble ? textInCircle(bubble)!.text.trim() : undefined, bubble });
      assign(e, 'axis-line');
      for (const c of bubbles) {
        assign(c, 'axis-bubble');
        assign(textInCircle(c)!, 'axis-label');
      }
    } else {
      axes.push({ line: { ...e, kind: 'line', a: s.a, b: s.b } as DxfLine });
      assign(e, 'axis-line');
    }
  }
  for (const e of axisEntities) if (!roles.has(e.handle)) reject(e, `${e.dxfType} on the axis layer is not an axis, bubble or label`);

  // ---- confirm columns (fill or axis intersection), the rest are wall piers ---------------
  const axisXs = axes.filter((a) => Math.abs(a.line.a.x - a.line.b.x) < 1e-6).map((a) => a.line.a.x);
  const axisYs = axes.filter((a) => Math.abs(a.line.a.y - a.line.b.y) < 1e-6).map((a) => a.line.a.y);
  const onIntersection = (p: Vec2): boolean => axisXs.some((x) => Math.abs(x - p.x) <= 0.05) && axisYs.some((y) => Math.abs(y - p.y) <= 0.05);
  for (const { entity, col } of candidates) {
    if (col.fillHandles.length || onIntersection(col.center)) {
      columns.push(col);
      assign(entity, 'column', col.fillHandles.length ? 'solid fill' : 'on an axis intersection');
    } else {
      walls.push({ handle: col.handle, ring: col.ring });
      assign(entity, 'wall', 'square pier (no fill, not on an axis intersection)');
    }
  }
  for (const h of unmatchedWallHatches) {
    const bb = h.loops.length ? ringBBox(h.loops.flat()) : null;
    const col = bb ? columns.find((c) => rectIoU(c.rect, bb) > 0.9) : undefined;
    if (col) {
      col.fillHandles.push(h.handle);
      assign(h, 'column-fill', `fill of column ${col.handle}`);
    } else if (bb && walls.some((w) => rectIoU(ringBBox(w.ring), bb) > 0.9)) {
      assign(h, 'wall-fill');
    } else {
      reject(h, `hatch "${h.pattern}" on the wall layer matches no column or wall footprint`);
    }
  }

  // ---- texts -----------------------------------------------------------------------------
  const areaRe = new RegExp(C.areaPattern, 'i');
  const levelRe = new RegExp(C.levelPattern);
  const names: DxfText[] = [];
  const areas: DxfText[] = [];
  const entranceLabels: DxfText[] = [];
  const levelMarks: DxfText[] = [];
  for (const e of textEntities) {
    if (roles.has(e.handle)) continue;
    if (e.kind !== 'text') {
      reject(e, `${e.dxfType} on the text layer is not part of a recognised symbol`);
      continue;
    }
    const s = e.text.trim();
    if (!s) assign(e, 'annotation-text', 'empty text');
    else if (areaRe.test(s)) areas.push(e);
    else if (levelRe.test(s)) {
      levelMarks.push(e);
      assign(e, 'level-mark');
    } else if (C.entranceKeywords.some((k) => turkishUpper(s) === turkishUpper(k))) {
      entranceLabels.push(e);
      assign(e, 'entrance-label');
    } else names.push(e);
  }
  const roomTexts: RoomText[] = names.map((n) => ({ name: n }));
  for (const a of areas) {
    let best: RoomText | null = null;
    let bestD = Infinity;
    for (const rt of roomTexts) {
      if (rt.area) continue;
      const dy = rt.name.position.y - a.position.y;
      const dx = Math.abs(rt.name.position.x - a.position.x);
      const d = Math.hypot(dx, dy);
      if (dy > 0 && d <= C.areaPairMaxDistance && d < bestD) {
        bestD = d;
        best = rt;
      }
    }
    const value = parseFloat((areaRe.exec(a.text.trim())?.[1] ?? 'NaN').replace(',', '.'));
    if (best) {
      best.area = a;
      best.areaValue = value;
      assign(a, 'room-area', `area of ${best.name.text}`);
    } else assign(a, 'annotation-text', 'area text without a room name above it');
  }
  for (const rt of roomTexts) assign(rt.name, 'room-name');

  // ---- dimensions, title block, unknown layers -------------------------------------------
  for (const e of on('dimensions')) assign(e, 'dimension');
  const titleTexts: string[] = [];
  for (const e of on('titleBlock')) {
    assign(e, 'title-block');
    if (e.kind === 'text') titleTexts.push(e.text);
  }
  for (const e of byRole.get('unknown') ?? []) reject(e, `layer "${e.layer}" has no classification rule`);

  // Anything still without a role (should not happen) is unclassified, never dropped.
  for (const e of entities) if (!roles.has(e.handle)) reject(e, 'no rule matched');

  const counts = new Map<string, { layer: string; type: string; role: EntityRole; count: number }>();
  for (const { entity, role } of roles.values()) {
    const k = `${entity.layer}|${entity.dxfType}|${role}`;
    const row = counts.get(k) ?? { layer: entity.layer, type: entity.dxfType, role, count: 0 };
    row.count++;
    counts.set(k, row);
  }
  const summary = [...counts.values()].sort((a, b) => a.layer.localeCompare(b.layer) || a.type.localeCompare(b.type));

  return {
    roles,
    walls,
    columns,
    doors,
    windows,
    furniture,
    roomTexts,
    entranceLabels,
    levelMarks,
    balconyLines,
    axes,
    northArrow,
    sections,
    titleTexts,
    unclassified,
    summary,
  };
}

/** Attach grid references ("B2") to columns that sit on an axis intersection. */
export function attachGridRefs(cls: Classification): void {
  const vertical = cls.axes.filter((a) => Math.abs(a.line.a.x - a.line.b.x) < 1e-6 && a.label);
  const horizontal = cls.axes.filter((a) => Math.abs(a.line.a.y - a.line.b.y) < 1e-6 && a.label);
  for (const c of cls.columns) {
    const v = vertical.find((a) => Math.abs(a.line.a.x - c.center.x) <= 0.05);
    const h = horizontal.find((a) => Math.abs(a.line.a.y - c.center.y) <= 0.05);
    if (v && h) c.gridRef = `${v.label}${h.label}`;
  }
}
