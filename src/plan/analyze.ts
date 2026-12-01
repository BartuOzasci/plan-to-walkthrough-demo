/**
 * Plan analysis: classified DXF entities → PlanModel (rooms, typed openings, zones, balcony…).
 */
import { CONFIG } from '../config';
import { attachGridRefs, classify, type Unclassified } from '../dxf/classify';
import type { DxfEntity } from '../dxf/entities';
import type { DxfLoadResult } from '../dxf/load';
import { planFurniture } from './furniture';
import { detectGaps, type Gap, matchGaps } from './gaps';
import {
  add,
  dot,
  fromAngle,
  intersection,
  type Poly,
  pointInPoly,
  polyFromRect,
  polyFromRing,
  rectArea,
  rectIntersection,
  ringBBox,
  scale,
  union,
  unionRect,
  type Vec2,
} from './geom';
import type { DoorOpening, Opening, OpeningSide, PassageOpening, PlanModel, RegionRef, Room, WallSide, WindowOpening } from './model';
import { buildBalcony, detectRooms, roomZones, splitKitchen } from './rooms';

function regionAt(p: Vec2, rooms: Room[]): RegionRef {
  const interior = rooms.find((r) => !r.exterior && pointInPoly(p, r.poly));
  if (interior) return { kind: 'room', roomId: interior.id };
  const ext = rooms.find((r) => r.exterior && pointInPoly(p, r.poly));
  if (ext) return { kind: 'room', roomId: ext.id };
  return { kind: 'outside' };
}

function sidesOf(g: Gap, rooms: Room[]): [OpeningSide, OpeningSide] {
  const probe = g.depth / 2 + 0.15;
  const minus = add(g.center, scale(g.v, -probe));
  const plus = add(g.center, scale(g.v, probe));
  return [
    { region: regionAt(minus, rooms), sign: -1 },
    { region: regionAt(plus, rooms), sign: 1 },
  ];
}

const roomOf = (r: RegionRef, rooms: Room[]): Room | undefined => (r.kind === 'room' ? rooms.find((x) => x.id === r.roomId) : undefined);
const isInterior = (r: RegionRef, rooms: Room[]): boolean => {
  const room = roomOf(r, rooms);
  return room !== undefined && !room.exterior;
};

/** Compass side of an exterior opening, from the direction that leads outside. */
function wallSideOf(g: Gap, exteriorSign: 1 | -1 | 0): WallSide {
  if (exteriorSign === 0) return 'interior';
  const out = scale(g.v, exteriorSign);
  if (Math.abs(out.x) >= Math.abs(out.y)) return out.x > 0 ? 'E' : 'W';
  return out.y > 0 ? 'N' : 'S';
}

export function analyzePlan(load: DxfLoadResult): PlanModel {
  const H = CONFIG.heights;
  const warnings: string[] = [...load.messages];
  const cls = classify(load.entities);
  attachGridRefs(cls);

  // --- walls, columns, solids --------------------------------------------------------------
  const wallPolys = union(cls.walls.map((w) => polyFromRing(w.ring)));
  const columnPolys = cls.columns.map((c) => polyFromRing(c.ring));
  const solids = union([...wallPolys, ...columnPolys]);

  // --- openings -----------------------------------------------------------------------------
  const gaps = detectGaps(wallPolys, wallPolys);
  const detection = matchGaps(gaps, cls.windows, cls.doors);
  warnings.push(...detection.warnings);

  // --- rooms -------------------------------------------------------------------------------
  const closed = union([...wallPolys, ...gaps.map((g) => polyFromRing(g.ring))]);
  const { balcony, warnings: bw } = buildBalcony(cls.balconyLines);
  warnings.push(...bw);
  const det = detectRooms(closed, cls.roomTexts, balcony);
  warnings.push(...det.warnings);
  const rooms = det.rooms;

  // Kitchen zone of an open-plan living room.
  let kitchenSplit: PlanModel['kitchenSplit'] = null;
  for (const room of rooms) {
    const up = room.name.toLocaleUpperCase('tr-TR');
    const kitchenWords = CONFIG.rooms.typeKeywords.find(([t]) => t === 'kitchen')?.[1] ?? [];
    if (room.type !== 'kitchen' && kitchenWords.some((w) => up.includes(w.toLocaleUpperCase('tr-TR')))) {
      const res = splitKitchen(room, cls.furniture, cls.columns);
      warnings.push(...res.warnings);
      if (res.split) kitchenSplit = res.split;
    }
  }
  for (const room of rooms) room.zones = roomZones(room, kitchenSplit);

  // --- envelope ----------------------------------------------------------------------------
  const envelopeFull = union([...closed, ...columnPolys]);
  const envelope = envelopeFull.map((p) => ({ outer: p.outer, holes: [] as Poly['holes'] }));
  const bounds = envelope.map((p) => ringBBox(p.outer)).reduce(unionRect, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

  // --- typed openings ----------------------------------------------------------------------
  const openings: Opening[] = [];
  const counters = { window: 0, door: 0, passage: 0 };
  for (const m of detection.matches) {
    const g = m.gap;
    const sides = sidesOf(g, rooms);
    const interiorIdx = sides.findIndex((s) => isInterior(s.region, rooms));
    const exteriorIdx = sides.findIndex((s) => !isInterior(s.region, rooms));
    const exteriorSign: 1 | -1 | 0 = interiorIdx >= 0 && exteriorIdx >= 0 ? sides[exteriorIdx].sign : 0;
    const wallSide = wallSideOf(g, exteriorSign);
    if (m.kind === 'window') {
      const roomRef = interiorIdx >= 0 ? sides[interiorIdx].region : sides[0].region;
      const room = roomRef.kind === 'room' ? rooms.find((r) => r.id === roomRef.roomId) : undefined;
      const type = room?.type ?? 'other';
      let sill = CONFIG.heights.windowSillByRoomType[type] ?? H.windowSill;
      const head = H.windowHead;
      if (sill >= head - 0.1) {
        warnings.push(`Window ${g.id}: sill ${sill} ≥ head ${head}; clamped.`);
        sill = head - 0.3;
      }
      // Glass plane from the symbol's middle line(s), expressed along the gap's v axis.
      const sym = m.symbol;
      const symMin = sym.alongX ? sym.rect.y0 : sym.rect.x0;
      const gapMin = dot(g.origin, g.v);
      const inner = sym.innerOffsets.length ? sym.innerOffsets[Math.floor((sym.innerOffsets.length - 1) / 2)] : g.depth / 2;
      const framePlane = Math.min(g.depth - 0.035, Math.max(0.035, symMin + inner - gapMin));
      const w: WindowOpening = {
        kind: 'window',
        id: `W${++counters.window}`,
        gap: g,
        sides,
        fills: [
          { z0: 0, z1: sill },
          { z0: head, z1: H.ceiling },
        ],
        wallSide,
        splitDepth: framePlane,
        symbol: sym,
        roomId: room?.id ?? null,
        sill,
        head,
        frosted: CONFIG.rooms.frostedRoomTypes.includes(type),
        framePlane,
        interiorSign: interiorIdx >= 0 ? sides[interiorIdx].sign : 1,
      };
      openings.push(w);
    } else if (m.kind === 'door') {
      const s = m.symbol;
      const hasOutside = sides.some((x) => x.region.kind === 'outside');
      const hasBalcony = sides.some((x) => roomOf(x.region, rooms)?.exterior === true);
      const doorType = hasOutside ? 'entrance' : hasBalcony ? 'balcony' : 'interior';
      const head = doorType === 'entrance' ? H.entranceDoorHead : doorType === 'balcony' ? H.balconyDoorHead : H.doorHead;
      const openDir = fromAngle(s.openAngle);
      const swingSign: 1 | -1 = dot(openDir, g.v) >= 0 ? 1 : -1;
      const hingeDepth = dot(add(s.hinge, scale(g.origin, -1)), g.v);
      const d: DoorOpening = {
        kind: 'door',
        id: `D${++counters.door}`,
        gap: g,
        sides,
        fills: head < H.ceiling ? [{ z0: head, z1: H.ceiling }] : [],
        wallSide,
        splitDepth: Math.min(g.depth, Math.max(0, hingeDepth)),
        symbol: s,
        doorType,
        head,
        hinge: s.hinge,
        closedAngle: s.closedAngle,
        openAngle: s.openAngle,
        sweep: s.sweep,
        width: g.width,
        swingSign,
        interiorSign: interiorIdx >= 0 ? sides[interiorIdx].sign : swingSign,
      };
      openings.push(d);
    } else {
      // Columns that protrude into the opening reduce its clear width.
      const obstructions: string[] = [];
      const blocked: [number, number][] = [];
      for (const c of cls.columns) {
        const i = rectIntersection(c.rect, g.rect);
        if (i.x1 - i.x0 > 1e-4 && i.y1 - i.y0 > 1e-4 && rectArea(i) > 1e-6) {
          obstructions.push(c.gridRef ? `column ${c.gridRef}` : `column ${c.handle}`);
          const corners = c.ring.map((p) => dot(add(p, scale(g.origin, -1)), g.u));
          blocked.push([Math.max(0, Math.min(...corners)), Math.min(g.width, Math.max(...corners))]);
        }
      }
      let clearWidth = g.width;
      if (blocked.length) {
        const cuts = [[0, 0] as [number, number], ...blocked.sort((a, b) => a[0] - b[0]), [g.width, g.width] as [number, number]];
        clearWidth = 0;
        let reach = 0;
        for (const [a, b] of cuts) {
          clearWidth = Math.max(clearWidth, a - reach);
          reach = Math.max(reach, b);
        }
      }
      const head = Math.min(H.passageHead, H.ceiling);
      const p: PassageOpening = {
        kind: 'passage',
        id: `P${++counters.passage}`,
        gap: g,
        sides,
        fills: head < H.ceiling ? [{ z0: head, z1: H.ceiling }] : [],
        wallSide,
        splitDepth: g.depth / 2,
        head,
        clearWidth,
        obstructions,
      };
      openings.push(p);
    }
  }
  for (const o of openings) {
    const names = o.sides.map((s) => (s.region.kind === 'room' ? s.region.roomId : 'outside'));
    if (names[0] === names[1]) warnings.push(`Opening ${o.id} has the same space (${names[0]}) on both sides.`);
  }

  // --- unclassified & unmatched entities ---------------------------------------------------
  const unclassified: Unclassified[] = [...cls.unclassified];
  const demote = (e: DxfEntity, reason: string): void => {
    unclassified.push({ entity: e, reason });
    const entry = cls.roles.get(e.handle);
    if (entry) {
      entry.role = 'unclassified';
      entry.note = reason;
    }
  };
  for (const w of detection.unmatchedWindows) for (const l of w.lines) demote(l, 'window symbol matches no wall opening');
  for (const d of detection.unmatchedDoors) {
    demote(d.arc, 'door symbol matches no wall opening');
    demote(d.leaf, 'door symbol matches no wall opening');
  }
  for (const t of det.strayNames) {
    const entry = cls.roles.get(t.name.handle);
    if (entry) {
      entry.role = 'annotation-text';
      entry.note = 'name text outside every room';
    }
    warnings.push(`Text "${t.name.text}" is not inside any room — kept as an annotation.`);
  }
  for (const u of load.unparsed) {
    unclassified.push({
      entity: { kind: 'unsupported', handle: u.handle, layer: u.layer, dxfType: u.type, anchor: u.anchor, note: 'skipped by the DXF parser' },
      reason: 'entity type not supported by the parser',
    });
  }
  for (const u of unclassified) console.warn(`[classify] ${u.entity.dxfType} ${u.entity.handle} on ${u.entity.layer}: ${u.reason}`);

  // --- spawn, north, title ------------------------------------------------------------------
  let spawn: PlanModel['spawn'] = null;
  const entrance = openings.find((o): o is DoorOpening => o.kind === 'door' && o.doorType === 'entrance');
  if (entrance) {
    const g = entrance.gap;
    const inward = scale(g.v, entrance.interiorSign);
    const faceDepth = entrance.interiorSign === 1 ? g.depth : 0;
    const facePoint = add(add(g.origin, scale(g.u, g.width / 2)), scale(g.v, faceDepth));
    spawn = { position: add(facePoint, scale(inward, CONFIG.spawn.insetFromDoor)), facing: inward };
  } else warnings.push('No entrance door found — no spawn point.');

  // Without a title block: "<bedrooms>+<living rooms> apartment" (the Turkish room-count convention).
  const bedrooms = rooms.filter((r) => r.type === 'bedroom').length;
  const livings = rooms.filter((r) => r.type === 'living').length;
  const title = cls.titleTexts.find((t) => /PLAN/i.test(t)) ?? cls.titleTexts[0] ?? `${bedrooms}+${livings} apartment`;

  // Sanity: openings must lie inside the envelope.
  for (const o of openings) {
    if (!intersection([polyFromRect(o.gap.rect)], envelope).length) warnings.push(`Opening ${o.id} lies outside the building envelope.`);
  }

  const model: PlanModel = {
    source: load.source,
    walls: wallPolys,
    columns: cls.columns.map((c) => ({ handle: c.handle, ring: c.ring, rect: c.rect, size: c.size, gridRef: c.gridRef })),
    solids,
    envelope,
    bounds,
    rooms,
    openings,
    balcony,
    furniture: cls.furniture,
    axes: cls.axes,
    sections: cls.sections,
    north: cls.northArrow?.direction ?? { x: 0, y: 1 },
    spawn,
    kitchenSplit,
    title,
    furniturePlan: { placements: [], unclassified: [], lights: [], warnings: [] },
    classification: cls,
    warnings,
    unclassified,
  };

  // --- furniture: classify the DXF outlines, then place the extras -----------------------
  model.furniturePlan = planFurniture(model);
  warnings.push(...model.furniturePlan.warnings);
  for (const u of model.furniturePlan.unclassified) {
    const entry = cls.roles.get(u.source.handle);
    if (!entry) continue;
    entry.role = 'unclassified';
    entry.note = u.reason;
    unclassified.push({ entity: entry.entity, reason: u.reason });
    console.warn(`[furniture] ${entry.entity.dxfType} ${u.source.handle}: ${u.reason}`);
  }
  return model;
}
