/**
 * Room detection. Closing every opening turns each room into a hole of the union
 * walls ∪ openings; the DXF name / area texts inside a hole name the room.
 */
import { CONFIG, type FinishBand, type RoomType } from '../config';
import type { ColumnSource, FurnitureSource, RoomText } from '../dxf/classify';
import type { DxfPolyline } from '../dxf/entities';
import {
  clipHalfPlane,
  difference,
  ensureCCW,
  pointInPoly,
  pointInRing,
  polyArea,
  ringBBox,
  rectCenter,
  rectH,
  rectW,
  type Poly,
  type Rect,
  type Ring,
  type Vec2,
} from './geom';
import type { BalconyModel, KitchenSplit, Room, Zone } from './model';

const trUpper = (s: string): string => s.toLocaleUpperCase('tr-TR');

export function slugify(name: string): string {
  const map: Record<string, string> = { ı: 'i', İ: 'i', ş: 's', Ş: 's', ğ: 'g', Ğ: 'g', ü: 'u', Ü: 'u', ö: 'o', Ö: 'o', ç: 'c', Ç: 'c' };
  return (
    name
      .replace(/[ıİşŞğĞüÜöÖçÇ]/g, (c) => map[c] ?? c)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'room'
  );
}

export function roomTypeOf(name: string): { type: RoomType; hasKitchen: boolean } {
  const up = trUpper(name);
  let type: RoomType = 'other';
  for (const [t, words] of CONFIG.rooms.typeKeywords) {
    if (words.some((w) => up.includes(trUpper(w)))) {
      type = t;
      break;
    }
  }
  const kitchenWords = CONFIG.rooms.typeKeywords.find(([t]) => t === 'kitchen')?.[1] ?? [];
  const hasKitchen = type !== 'kitchen' && kitchenWords.some((w) => up.includes(trUpper(w)));
  return { type, hasKitchen };
}

export function wallFinishFor(name: string, type: RoomType): FinishBand[] {
  const f = CONFIG.rooms.wallFinish;
  const byName = Object.entries(f.byName).find(([n]) => trUpper(n) === trUpper(name))?.[1];
  return byName ?? f.byType[type] ?? f.default;
}

export interface RoomDetection {
  rooms: Room[];
  /** Name texts that are not inside any room (kept as annotations). */
  strayNames: RoomText[];
  warnings: string[];
}

/**
 * @param closed union(walls ∪ gap rectangles) — its holes are the rooms.
 */
export function detectRooms(closed: Poly[], texts: RoomText[], balcony: BalconyModel | null): RoomDetection {
  const warnings: string[] = [];
  const holes: Poly[] = [];
  for (const p of closed) {
    for (const h of p.holes) {
      const outer = ensureCCW(h);
      // Islands: other polygons sitting inside this hole.
      const islands = closed.filter((q) => q !== p && q.outer.every((v) => pointInRing(v, outer))).map((q) => q.outer);
      holes.push({ outer, holes: islands });
    }
  }

  const assigned = new Map<Poly, RoomText[]>();
  const strayNames: RoomText[] = [];
  const balconyTexts: RoomText[] = [];
  for (const t of texts) {
    const hole = holes.find((h) => pointInPoly(t.name.position, h));
    if (hole) {
      const list = assigned.get(hole) ?? [];
      list.push(t);
      assigned.set(hole, list);
    } else if (balcony && pointInPoly(t.name.position, balcony.slab)) {
      balconyTexts.push(t);
    } else {
      strayNames.push(t);
    }
  }

  const rooms: Room[] = [];
  const makeRoom = (poly: Poly, list: RoomText[], exterior: boolean): Room => {
    const sorted = [...list].sort((a, b) => b.name.height - a.name.height || Number.parseInt(a.name.handle, 16) - Number.parseInt(b.name.handle, 16));
    const name = sorted.length ? sorted.map((t) => t.name.text.trim()).join(' + ') : `ODA ${rooms.length + 1}`;
    if (sorted.length > 1) warnings.push(`Room labels ${sorted.map((t) => `"${t.name.text}"`).join(', ')} share one space; merged as "${name}".`);
    const { type } = roomTypeOf(name);
    const primary = sorted[0];
    const bbox = ringBBox(poly.outer);
    const area = polyArea(poly);
    return {
      id: slugify(name),
      index: 0,
      name,
      type: exterior && type === 'other' ? 'balcony' : type,
      poly,
      area,
      areaText: primary?.areaValue,
      areaTextRaw: primary?.area?.text,
      labelPos: primary ? primary.name.position : rectCenter(bbox),
      bbox,
      exterior,
      zones: [],
      wallFinish: wallFinishFor(name, type),
      textHandles: sorted.flatMap((t) => [t.name.handle, ...(t.area ? [t.area.handle] : [])]),
    };
  };

  for (const hole of holes) {
    const list = assigned.get(hole) ?? [];
    if (!list.length) warnings.push(`An enclosed space of ${polyArea(hole).toFixed(2)} m² near ${rectCenter(ringBBox(hole.outer)).x.toFixed(2)},${rectCenter(ringBBox(hole.outer)).y.toFixed(2)} has no name text.`);
    rooms.push(makeRoom(hole, list, false));
  }
  if (balcony) {
    if (!balconyTexts.length) warnings.push('Balcony outline found but no name text inside it.');
    const room = makeRoom(balcony.deck, balconyTexts, true);
    balcony.roomId = room.id;
    rooms.push(room);
  }

  // Unique ids and 1-based indices in DXF label order (handles grow in drawing order).
  const seen = new Map<string, number>();
  for (const r of rooms) {
    const n = seen.get(r.id) ?? 0;
    seen.set(r.id, n + 1);
    if (n) r.id = `${r.id}-${n + 1}`;
  }
  const order = (r: Room): number => (r.textHandles.length ? Number.parseInt(r.textHandles[0], 16) : Number.MAX_SAFE_INTEGER);
  rooms.sort((a, b) => order(a) - order(b));
  rooms.forEach((r, i) => (r.index = i + 1));
  return { rooms, strayNames, warnings };
}

/** Close an open balcony polyline along the facade (first and last vertex joined). */
function closeOutline(p: DxfPolyline): Ring {
  return ensureCCW(p.points.slice());
}

export function buildBalcony(lines: DxfPolyline[]): { balcony: BalconyModel | null; warnings: string[] } {
  const warnings: string[] = [];
  if (!lines.length) return { balcony: null, warnings };
  const outlines = lines
    .filter((l) => l.points.length >= 3)
    .map((l) => ({ line: l, ring: closeOutline(l) }))
    .sort((a, b) => polyArea({ outer: b.ring, holes: [] }) - polyArea({ outer: a.ring, holes: [] }));
  if (!outlines.length) {
    warnings.push('Balcony layer has no usable outline.');
    return { balcony: null, warnings };
  }
  const slab: Poly = { outer: outlines[0].ring, holes: [] };
  const deck: Poly = outlines[1] ? { outer: outlines[1].ring, holes: [] } : slab;
  if (!outlines[1]) warnings.push('Balcony has a single outline; no parapet inner line — using the slab edge for the deck.');
  const parapet = outlines[1] ? difference([slab], [deck]) : [];
  // Rail path: centre of the parapet strip, vertex by vertex when both lines have the same shape.
  const a = outlines[0].line.points;
  const b = outlines[1]?.line.points;
  const railPath =
    b && a.length === b.length ? a.map((p, i) => ({ x: (p.x + b[i].x) / 2, y: (p.y + b[i].y) / 2 })) : (b ?? a).map((p) => ({ ...p }));
  return { balcony: { slab, deck, parapet, railPath, roomId: null }, warnings };
}

/**
 * Split an open-plan living room with a kitchen into zones. The kitchen zone starts `margin`
 * before the first kitchen counter (furniture rectangles that hold the sink / hob circles,
 * plus rectangles touching them) and snaps to a nearby column face.
 */
export function splitKitchen(room: Room, furniture: FurnitureSource[], columns: ColumnSource[]): { split: KitchenSplit | null; warnings: string[] } {
  const warnings: string[] = [];
  const K = CONFIG.rooms.kitchenZone;
  const inRoom = (p: Vec2): boolean => pointInPoly(p, room.poly);
  const rects = furniture.filter((f) => f.shape === 'rect' && inRoom(f.center));
  const fixtures = furniture.filter((f) => (f.shape === 'circle' || f.shape === 'ellipse') && inRoom(f.center));
  const within = (r: Rect, p: Vec2): boolean => p.x >= r.x0 - 1e-6 && p.x <= r.x1 + 1e-6 && p.y >= r.y0 - 1e-6 && p.y <= r.y1 + 1e-6;
  const touching = (a: Rect, b: Rect): boolean => a.x0 <= b.x1 + 1e-6 && b.x0 <= a.x1 + 1e-6 && a.y0 <= b.y1 + 1e-6 && b.y0 <= a.y1 + 1e-6;
  const counters = rects.filter((r) => fixtures.some((f) => within(r.rect, f.center)));
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rects) {
      if (counters.includes(r)) continue;
      if (counters.some((c) => touching(c.rect, r.rect))) {
        counters.push(r);
        grew = true;
      }
    }
  }
  const axis: 'x' | 'y' = rectW(room.bbox) >= rectH(room.bbox) ? 'x' : 'y';
  const lo = axis === 'x' ? room.bbox.x0 : room.bbox.y0;
  const hi = axis === 'x' ? room.bbox.x1 : room.bbox.y1;
  if (!counters.length) {
    warnings.push(`No kitchen counters found in "${room.name}" — using the reference split ${K.fallbackSplit}.`);
    if (K.fallbackSplit > lo && K.fallbackSplit < hi) {
      return { split: { roomId: room.id, axis, value: K.fallbackSplit, kitchenSide: 1, method: 'fallback (reference facts)' }, warnings };
    }
    return { split: null, warnings };
  }
  const cMin = Math.min(...counters.map((c) => (axis === 'x' ? c.rect.x0 : c.rect.y0)));
  const cMax = Math.max(...counters.map((c) => (axis === 'x' ? c.rect.x1 : c.rect.y1)));
  const centre = (lo + hi) / 2;
  const kitchenSide: 1 | -1 = (cMin + cMax) / 2 >= centre ? 1 : -1;
  let value = kitchenSide === 1 ? cMin - K.margin : cMax + K.margin;
  let method = `${kitchenSide === 1 ? 'first' : 'last'} counter edge ${(kitchenSide === 1 ? cMin : cMax).toFixed(2)} ${kitchenSide === 1 ? '−' : '+'} ${K.margin.toFixed(2)}`;
  // Snap to the face of a column that touches the room.
  const m = 0.05;
  const faces = columns
    .filter((c) => c.rect.x0 <= room.bbox.x1 + m && c.rect.x1 >= room.bbox.x0 - m && c.rect.y0 <= room.bbox.y1 + m && c.rect.y1 >= room.bbox.y0 - m)
    .flatMap((c) => (axis === 'x' ? [c.rect.x0, c.rect.x1] : [c.rect.y0, c.rect.y1]));
  const snap = faces.filter((f) => Math.abs(f - value) <= K.columnSnap).sort((a, b) => Math.abs(a - value) - Math.abs(b - value))[0];
  if (snap !== undefined) {
    if (Math.abs(snap - value) > 1e-6) method += `, snapped to column face ${snap.toFixed(2)}`;
    else method += ', aligned with a column face';
    value = snap;
  }
  return { split: { roomId: room.id, axis, value, kitchenSide, method }, warnings };
}

/** Floor zones of a room (kitchen split or a single zone). */
export function roomZones(room: Room, split: KitchenSplit | null): Zone[] {
  const floorFor = (t: RoomType) => CONFIG.rooms.floorByType[t];
  if (!split || split.roomId !== room.id) {
    return [{ id: `${room.id}/floor`, label: room.name, type: room.type, polys: [room.poly], floor: floorFor(room.type) }];
  }
  const p = split.axis === 'x' ? { x: split.value, y: 0 } : { x: 0, y: split.value };
  const n = split.axis === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 };
  const plus = clipHalfPlane([room.poly], p, n);
  const minus = clipHalfPlane([room.poly], p, { x: -n.x, y: -n.y });
  const kitchen = split.kitchenSide === 1 ? plus : minus;
  const rest = split.kitchenSide === 1 ? minus : plus;
  const kitchenWord = trUpper(room.name).includes('MUTFAK') ? 'MUTFAK' : 'KITCHEN';
  const restName = room.name.split('+')[0].trim() || room.name;
  return [
    { id: `${room.id}/main`, label: restName, type: room.type, polys: rest, floor: floorFor(room.type) },
    { id: `${room.id}/kitchen`, label: kitchenWord, type: 'kitchen', polys: kitchen, floor: floorFor('kitchen') },
  ];
}
