/**
 * Fallback: synthesise DXF-like entities from the reference facts, so the same pipeline can
 * still build the apartment when the DXF file is missing or unreadable.
 */
import { CONFIG } from '../config';
import {
  add,
  angleOf,
  difference,
  fromAngle,
  type Poly,
  pointInPoly,
  pointInRing,
  polyArea,
  polyFromRect,
  type Rect,
  rectToRing,
  scale,
  union,
  type Vec2,
  wrapAngle,
} from '../plan/geom';
import type { DxfEntity } from './entities';
import { FACTS } from './facts';

const L = CONFIG.dxf.layers;
let handleSeed = 0x1000;
const nextHandle = (): string => (handleSeed++).toString(16).toUpperCase();

function windowRect(w: (typeof FACTS.windows)[number]): Rect {
  const t = FACTS.building.exteriorWall;
  if (w.fixed === 'y') {
    const y0 = w.at <= 0 ? w.at : w.at - t;
    return { x0: w.from, y0, x1: w.to, y1: y0 + t };
  }
  const x0 = w.at <= 0 ? w.at : w.at - t;
  return { x0, y0: w.from, x1: x0 + t, y1: w.to };
}

interface SynthDoor {
  rect: Rect;
  hinge: Vec2;
  width: number;
  closed: number;
  open: number;
}

/** Find the door opening rectangle from hinge + width: it must cut solid wall, swing into a room. */
function solveDoor(hinge: Vec2, width: number, walls: Poly[], rooms: Rect[]): SynthDoor | null {
  const inWall = (p: Vec2): boolean => walls.some((w) => pointInPoly(p, w));
  const inRoom = (p: Vec2): number => rooms.findIndex((r) => pointInRing(p, rectToRing(r)));
  const dirs = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  for (const a of dirs) {
    const d = fromAngle(a);
    for (const sgn of [1, -1]) {
      const n = { x: -d.y * sgn, y: d.x * sgn }; // into the wall
      const probe = (s: number): Vec2 => add(add(hinge, scale(d, width / 2)), scale(n, s));
      let t = 0;
      while (t < 0.5 && inWall(probe(t + 0.005))) t += 0.005;
      // Refine the far wall face by bisection.
      let lo = t;
      let hi = t + 0.005;
      for (let k = 0; k < 16; k++) {
        const m = (lo + hi) / 2;
        if (inWall(probe(m))) lo = m;
        else hi = m;
      }
      t = Math.round(((lo + hi) / 2) * 1e4) / 1e4;
      if (t < 0.05) continue;
      const samples = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => add(hinge, scale(d, width * f)));
      if (!samples.every((p) => inWall(add(p, scale(n, t / 2))))) continue;
      const swingRooms = new Set(samples.map((p) => inRoom(add(p, scale(n, -0.05)))));
      if (swingRooms.size !== 1 || swingRooms.has(-1)) continue;
      const far = add(hinge, scale(n, t));
      const corners = [hinge, add(hinge, scale(d, width)), far, add(far, scale(d, width))];
      const rect: Rect = {
        x0: Math.min(...corners.map((c) => c.x)),
        y0: Math.min(...corners.map((c) => c.y)),
        x1: Math.max(...corners.map((c) => c.x)),
        y1: Math.max(...corners.map((c) => c.y)),
      };
      return { rect, hinge, width, closed: a, open: angleOf(scale(n, -1)) };
    }
  }
  return null;
}

export function synthesizeEntitiesFromFacts(): DxfEntity[] {
  handleSeed = 0x1000;
  const out: DxfEntity[] = [];
  const B = FACTS.building;
  const roomRects = FACTS.rooms.filter((r) => r.name !== 'BALKON').flatMap((r) => r.boxes);
  const building = polyFromRect({ x0: 0, y0: 0, x1: B.width, y1: B.depth });

  const windowRects = FACTS.windows.map(windowRect);
  let walls = difference([building], [...roomRects, ...windowRects, FACTS.passage.rect].map(polyFromRect));

  const doors: SynthDoor[] = [];
  for (const d of FACTS.doors) {
    const balconyRect = FACTS.rooms.find((r) => r.name === 'BALKON')?.boxes ?? [];
    const sd = solveDoor(d.hinge, d.width, walls, [...roomRects, ...balconyRect]);
    if (sd) doors.push(sd);
  }
  walls = difference(
    walls,
    doors.map((d) => polyFromRect(d.rect)),
  );
  walls = union(walls).filter((w) => polyArea(w) > 1e-4);

  for (const w of walls) {
    const pts = w.outer;
    out.push({ handle: nextHandle(), layer: L.walls[0], dxfType: 'LWPOLYLINE', kind: 'polyline', closed: true, points: pts, vertices: pts.map((p) => ({ ...p, bulge: 0 })) });
  }
  // Doors: open leaf line + 90° swing arc centred on the hinge.
  for (const d of doors) {
    const ccw = wrapAngle(d.open - d.closed) > 0;
    out.push({ handle: nextHandle(), layer: L.doors[0], dxfType: 'LINE', kind: 'line', a: d.hinge, b: add(d.hinge, scale(fromAngle(d.open), d.width)) });
    out.push({
      handle: nextHandle(),
      layer: L.doors[0],
      dxfType: 'ARC',
      kind: 'arc',
      center: d.hinge,
      radius: d.width,
      startAngle: ccw ? d.closed : d.open,
      endAngle: ccw ? d.open : d.closed,
    });
  }
  // Windows: three parallel lines (faces + glass) and two jamb lines.
  for (const w of windowRects) {
    const horizontal = w.x1 - w.x0 > w.y1 - w.y0;
    const lines: [Vec2, Vec2][] = horizontal
      ? [0, 0.5, 1].map(
          (f) =>
            [
              { x: w.x0, y: w.y0 + (w.y1 - w.y0) * f },
              { x: w.x1, y: w.y0 + (w.y1 - w.y0) * f },
            ] as [Vec2, Vec2],
        )
      : [0, 0.5, 1].map(
          (f) =>
            [
              { x: w.x0 + (w.x1 - w.x0) * f, y: w.y0 },
              { x: w.x0 + (w.x1 - w.x0) * f, y: w.y1 },
            ] as [Vec2, Vec2],
        );
    lines.push(
      horizontal
        ? [
            { x: w.x0, y: w.y0 },
            { x: w.x0, y: w.y1 },
          ]
        : [
            { x: w.x0, y: w.y0 },
            { x: w.x1, y: w.y0 },
          ],
    );
    lines.push(
      horizontal
        ? [
            { x: w.x1, y: w.y0 },
            { x: w.x1, y: w.y1 },
          ]
        : [
            { x: w.x0, y: w.y1 },
            { x: w.x1, y: w.y1 },
          ],
    );
    for (const [a, b] of lines) out.push({ handle: nextHandle(), layer: L.windows[0], dxfType: 'LINE', kind: 'line', a, b });
  }
  // Room names and areas.
  for (const room of FACTS.rooms) {
    const biggest = [...room.boxes].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0];
    const c = { x: (biggest.x0 + biggest.x1) / 2, y: (biggest.y0 + biggest.y1) / 2 };
    const area = room.boxes.reduce((s, b) => s + (b.x1 - b.x0) * (b.y1 - b.y0), 0);
    out.push({ handle: nextHandle(), layer: L.text[0], dxfType: 'TEXT', kind: 'text', position: { x: c.x, y: c.y + 0.15 }, text: room.name, height: 0.2, rotationDeg: 0 });
    out.push({
      handle: nextHandle(),
      layer: L.text[0],
      dxfType: 'TEXT',
      kind: 'text',
      position: { x: c.x, y: c.y - 0.15 },
      text: `${area.toFixed(2)} m²`,
      height: 0.15,
      rotationDeg: 0,
    });
  }
  // Balcony: slab edge + parapet inner line (open polylines ending on the facade).
  const s = FACTS.balcony.slab;
  const p = FACTS.balcony.parapet;
  const slabLine: Vec2[] = [
    { x: s.x0, y: s.y1 },
    { x: s.x0, y: s.y0 },
    { x: s.x1, y: s.y0 },
    { x: s.x1, y: s.y1 },
  ];
  const innerLine: Vec2[] = [
    { x: s.x0 + p, y: s.y1 },
    { x: s.x0 + p, y: s.y0 + p },
    { x: s.x1 - p, y: s.y0 + p },
    { x: s.x1 - p, y: s.y1 },
  ];
  for (const pts of [slabLine, innerLine]) {
    out.push({ handle: nextHandle(), layer: L.balcony[0], dxfType: 'LWPOLYLINE', kind: 'polyline', closed: false, points: pts, vertices: pts.map((q) => ({ ...q, bulge: 0 })) });
  }
  // Furniture footprints given in the brief.
  for (const f of FACTS.furniture) {
    if (f.rect) {
      const pts = rectToRing(f.rect);
      out.push({ handle: nextHandle(), layer: L.furniture[0], dxfType: 'LWPOLYLINE', kind: 'polyline', closed: true, points: pts, vertices: pts.map((q) => ({ ...q, bulge: 0 })) });
    } else if (f.circle) {
      out.push({ handle: nextHandle(), layer: L.furniture[0], dxfType: 'CIRCLE', kind: 'circle', center: f.circle.center, radius: f.circle.radius });
    } else if (f.ellipse) {
      out.push({
        handle: nextHandle(),
        layer: L.furniture[0],
        dxfType: 'ELLIPSE',
        kind: 'ellipse',
        center: f.ellipse.center,
        majorAxis: { x: 0, y: 0.28 },
        ratio: 0.65,
        startParam: 0,
        endParam: 2 * Math.PI,
      });
    }
  }
  // Entrance marker outside the entrance door.
  const entrance = FACTS.doors.find((d) => d.type === 'entrance');
  if (entrance) {
    out.push({
      handle: nextHandle(),
      layer: L.text[0],
      dxfType: 'TEXT',
      kind: 'text',
      position: { x: entrance.hinge.x + entrance.width / 2, y: B.depth + 1.0 },
      text: 'GİRİŞ',
      height: 0.16,
      rotationDeg: 0,
    });
  }
  return out;
}
