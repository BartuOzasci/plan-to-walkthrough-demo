/**
 * Validation of the parsed plan.
 * - The sample drawing is checked against the reference facts from the brief. Rule: when they
 *   disagree, the DXF wins — the row is flagged ⚠ and a warning is printed.
 * - Any other drawing gets an inventory of what was detected, with consistency checks (area
 *   texts vs computed areas, unclassified entities) instead of reference values.
 */
import { CONFIG } from '../config';
import { FACTS } from '../dxf/facts';
import type { DxfLoadResult } from '../dxf/load';
import { dist, fmt, fmtPt, fmtRect, polyArea, polyFromRect, type Rect, rectIoU, ringBBox, union, xorArea } from './geom';
import type { DoorOpening, Opening, PassageOpening, PlanModel, Room, WindowOpening } from './model';

export type Status = 'ok' | 'warn' | 'missing' | 'extra' | 'info';
export const STATUS_ICON: Record<Status, string> = { ok: '✓', warn: '⚠', missing: '✗', extra: '+', info: '·' };

export interface ValidationRow {
  id: string;
  item: string;
  dxf: string;
  facts: string;
  delta: string;
  status: Status;
  note: string;
}
export interface ValidationSection {
  title: string;
  rows: ValidationRow[];
}
export interface ValidationReport {
  /** 'facts': compared with the reference facts; 'inventory': detected items only. */
  kind: 'facts' | 'inventory';
  /** Short description for badges ("vs. reference facts" / "detected in the DXF"). */
  label: string;
  source: 'dxf' | 'fallback';
  sections: ValidationSection[];
  warnings: string[];
  totals: Record<Status, number>;
}

const tr = (s: string): string => s.toLocaleUpperCase('tr-TR').trim();
const maxRectDelta = (a: Rect, b: Rect): number => Math.max(Math.abs(a.x0 - b.x0), Math.abs(a.y0 - b.y0), Math.abs(a.x1 - b.x1), Math.abs(a.y1 - b.y1));

function regionName(plan: PlanModel, o: Opening, idx: 0 | 1): string {
  const r = o.sides[idx].region;
  if (r.kind === 'outside') return 'outside';
  return plan.rooms.find((x) => x.id === r.roomId)?.name ?? r.roomId;
}
function between(plan: PlanModel, o: Opening): string {
  return `${regionName(plan, o, 0)} ↔ ${regionName(plan, o, 1)}`;
}

export function validatePlan(plan: PlanModel, load: DxfLoadResult): ValidationReport {
  const tol = CONFIG.tolerance.validation;
  const aTol = CONFIG.tolerance.area;
  const warnings: string[] = [];
  const sections: ValidationSection[] = [];
  const warn = (row: ValidationRow): void => {
    if (row.status === 'warn') warnings.push(`${row.id} ${row.item}: DXF ${row.dxf} vs facts ${row.facts}${row.delta ? ` (${row.delta})` : ''} — using the DXF value.`);
    if (row.status === 'missing') warnings.push(`${row.id} ${row.item}: in the facts but not found in the DXF.`);
    if (row.status === 'extra') warnings.push(`${row.id} ${row.item}: found in the DXF but not listed in the facts.`);
  };

  // ---- rooms --------------------------------------------------------------------------------
  const roomRows: ValidationRow[] = [];
  const usedRooms = new Set<Room>();
  for (const f of FACTS.rooms) {
    const room = plan.rooms.find((r) => tr(r.name) === tr(f.name));
    const factPoly = union(f.boxes.map(polyFromRect));
    const factArea = factPoly.reduce((s, p) => s + polyArea(p), 0);
    const factBox = f.boxes.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
    if (!room) {
      const row: ValidationRow = { id: '—', item: f.name, dxf: 'not found', facts: fmtRect(factBox), delta: '', status: 'missing', note: '' };
      roomRows.push(row);
      warn(row);
      continue;
    }
    usedRooms.add(room);
    // The balcony fact describes the slab outline; the room polygon is the deck inside the parapet.
    const isBalcony = room.exterior && plan.balcony;
    const shape = isBalcony ? [plan.balcony!.slab] : [room.poly];
    const shapeBox = ringBBox(shape[0].outer);
    const xa = xorArea(shape, factPoly);
    const shapeArea = shape.reduce((s, p) => s + polyArea(p), 0);
    const notes: string[] = [];
    const shapeOk = xa <= aTol;
    if (room.areaText !== undefined) {
      const d = room.areaText - (isBalcony ? shapeArea : room.area);
      notes.push(`text ${room.areaTextRaw ?? fmt(room.areaText)}${Math.abs(d) > aTol ? ` ≠ computed ${fmt(isBalcony ? shapeArea : room.area)}` : ' = computed'}`);
    }
    if (isBalcony) notes.push(`deck inside parapet ${fmt(room.area)} m²`);
    if (room.zones.length > 1) notes.push(`zones: ${room.zones.map((z) => `${z.label} (${z.floor})`).join(', ')}`);
    else notes.push(`floor: ${room.zones[0]?.floor ?? '—'}`);
    const row: ValidationRow = {
      id: `R${room.index}`,
      item: room.name,
      dxf: `${fmtRect(shapeBox)} · ${fmt(shapeArea)} m²`,
      facts: `${fmtRect(factBox)} · ${fmt(factArea)} m²`,
      delta: `xor ${fmt(xa, 3)} m², bbox ${fmt(maxRectDelta(shapeBox, factBox), 3)}`,
      status: shapeOk ? 'ok' : 'warn',
      note: notes.join('; '),
    };
    roomRows.push(row);
    warn(row);
    if (room.areaText !== undefined && Math.abs(room.areaText - (isBalcony ? shapeArea : room.area)) > aTol) {
      warnings.push(
        `${room.name}: area text ${room.areaTextRaw} differs from the computed ${fmt(isBalcony ? shapeArea : room.area)} m² (slab) / ${fmt(room.area)} m² (deck) — keeping the DXF text for the HUD.`,
      );
    }
  }
  for (const r of plan.rooms) {
    if (usedRooms.has(r)) continue;
    const row: ValidationRow = { id: `R${r.index}`, item: r.name, dxf: `${fmtRect(r.bbox)} · ${fmt(r.area)} m²`, facts: '—', delta: '', status: 'extra', note: '' };
    roomRows.push(row);
    warn(row);
  }
  sections.push({ title: 'Rooms', rows: roomRows });

  // ---- doors --------------------------------------------------------------------------------
  const doorRows: ValidationRow[] = [];
  const doors = plan.openings.filter((o): o is DoorOpening => o.kind === 'door');
  const usedDoors = new Set<DoorOpening>();
  for (const f of FACTS.doors) {
    const d = doors.filter((x) => !usedDoors.has(x)).sort((a, b) => dist(a.hinge, f.hinge) - dist(b.hinge, f.hinge))[0];
    if (!d || dist(d.hinge, f.hinge) > 0.3) {
      const row: ValidationRow = { id: '—', item: f.label, dxf: 'not found', facts: `hinge ${fmtPt(f.hinge)} / ${fmt(f.width)}`, delta: '', status: 'missing', note: '' };
      doorRows.push(row);
      warn(row);
      continue;
    }
    usedDoors.add(d);
    const dh = dist(d.hinge, f.hinge);
    const dw = Math.abs(d.width - f.width);
    const typeOk = d.doorType === f.type;
    const deg = (a: number): string => `${Math.round((a * 180) / Math.PI)}°`;
    const row: ValidationRow = {
      id: d.id,
      item: `${f.label}`,
      dxf: `hinge ${fmtPt(d.hinge)} / ${fmt(d.width)} · ${d.doorType}`,
      facts: `hinge ${fmtPt(f.hinge)} / ${fmt(f.width)} · ${f.type}`,
      delta: `Δhinge ${fmt(dh, 3)}, Δw ${fmt(dw, 3)}`,
      status: dh <= tol && dw <= tol && typeOk ? 'ok' : 'warn',
      note: `${between(plan, d)}; swing ${deg(d.closedAngle)}→${deg(d.openAngle)}; head ${fmt(d.head)} m`,
    };
    doorRows.push(row);
    warn(row);
  }
  for (const d of doors) {
    if (usedDoors.has(d)) continue;
    const row: ValidationRow = {
      id: d.id,
      item: `Door (${d.doorType})`,
      dxf: `hinge ${fmtPt(d.hinge)} / ${fmt(d.width)}`,
      facts: '—',
      delta: '',
      status: 'extra',
      note: between(plan, d),
    };
    doorRows.push(row);
    warn(row);
  }
  sections.push({ title: 'Doors', rows: doorRows });

  // ---- windows ------------------------------------------------------------------------------
  const winRows: ValidationRow[] = [];
  const wins = plan.openings.filter((o): o is WindowOpening => o.kind === 'window');
  const usedWins = new Set<WindowOpening>();
  for (const f of FACTS.windows) {
    const candidates = wins.filter((w) => {
      if (usedWins.has(w)) return false;
      const r = w.gap.rect;
      const onLine = f.fixed === 'y' ? f.at >= r.y0 - tol && f.at <= r.y1 + tol : f.at >= r.x0 - tol && f.at <= r.x1 + tol;
      const [a, b] = f.fixed === 'y' ? [r.x0, r.x1] : [r.y0, r.y1];
      return onLine && Math.min(b, f.to) - Math.max(a, f.from) > 0;
    });
    const w = candidates[0];
    const factSpan = `${f.fixed}=${fmt(f.at)}: ${fmt(f.from)}–${fmt(f.to)}`;
    if (!w) {
      const row: ValidationRow = { id: '—', item: f.label, dxf: 'not found', facts: factSpan, delta: '', status: 'missing', note: '' };
      winRows.push(row);
      warn(row);
      continue;
    }
    usedWins.add(w);
    const r = w.gap.rect;
    const [a, b] = f.fixed === 'y' ? [r.x0, r.x1] : [r.y0, r.y1];
    const d = Math.max(Math.abs(a - f.from), Math.abs(b - f.to));
    const room = plan.rooms.find((x) => x.id === w.roomId);
    const roomOk = room ? tr(room.name) === tr(f.room) : false;
    const frostOk = (f.frosted ?? false) === w.frosted;
    const row: ValidationRow = {
      id: w.id,
      item: f.label,
      dxf: `${f.fixed}=${fmt(f.at)}: ${fmt(a)}–${fmt(b)} (${fmt(b - a)} m) · ${w.wallSide}`,
      facts: factSpan,
      delta: `Δ ${fmt(d, 3)}`,
      status: d <= tol && roomOk && frostOk ? 'ok' : 'warn',
      note: `${room?.name ?? '?'}; sill ${fmt(w.sill)} / head ${fmt(w.head)}${w.frosted ? '; frosted' : ''}; glass at ${fmt(w.framePlane, 3)} of ${fmt(w.gap.depth)}`,
    };
    winRows.push(row);
    warn(row);
  }
  for (const w of wins) {
    if (usedWins.has(w)) continue;
    const row: ValidationRow = { id: w.id, item: 'Window', dxf: fmtRect(w.gap.rect), facts: '—', delta: '', status: 'extra', note: '' };
    winRows.push(row);
    warn(row);
  }
  sections.push({ title: 'Windows', rows: winRows });

  // ---- passages -----------------------------------------------------------------------------
  const passRows: ValidationRow[] = [];
  const passages = plan.openings.filter((o): o is PassageOpening => o.kind === 'passage');
  const fp = FACTS.passage;
  const p = passages.sort((x, y) => maxRectDelta(x.gap.rect, fp.rect) - maxRectDelta(y.gap.rect, fp.rect))[0];
  if (p && maxRectDelta(p.gap.rect, fp.rect) < 0.5) {
    const d = maxRectDelta(p.gap.rect, fp.rect);
    const names = [regionName(plan, p, 0), regionName(plan, p, 1)].map(tr).sort();
    const pairOk = names.join('|') === fp.between.map(tr).sort().join('|');
    const row: ValidationRow = {
      id: p.id,
      item: fp.label,
      dxf: `${fmtRect(p.gap.rect)} · ${fmt(p.gap.width)} m`,
      facts: `${fmtRect(fp.rect)} · ${fmt(fp.width)} m`,
      delta: `Δ ${fmt(d, 3)}`,
      status: d <= tol && pairOk ? 'ok' : 'warn',
      note: `${between(plan, p)}; head ${fmt(p.head)} m${p.obstructions.length ? `; clear width ${fmt(p.clearWidth)} m (${p.obstructions.join(', ')} protrudes)` : ''}`,
    };
    passRows.push(row);
    warn(row);
    if (p.obstructions.length)
      warnings.push(`${p.id}: wall gap is ${fmt(p.gap.width)} m as in the facts, but ${p.obstructions.join(', ')} narrows the clear width to ${fmt(p.clearWidth)} m.`);
  } else {
    const row: ValidationRow = { id: '—', item: fp.label, dxf: 'not found', facts: fmtRect(fp.rect), delta: '', status: 'missing', note: '' };
    passRows.push(row);
    warn(row);
  }
  for (const q of passages) {
    if (q === p && passRows[0]?.status !== 'missing') continue;
    const row: ValidationRow = { id: q.id, item: 'Passage', dxf: fmtRect(q.gap.rect), facts: '—', delta: '', status: 'extra', note: between(plan, q) };
    passRows.push(row);
    warn(row);
  }
  sections.push({ title: 'Open passages', rows: passRows });

  // ---- furniture ------------------------------------------------------------------------------
  const furnRows: ValidationRow[] = [];
  const fplan = plan.furniturePlan;
  for (const f of FACTS.furniture) {
    const src = plan.furniture.find((s) =>
      f.rect ? s.shape !== 'circle' && s.shape !== 'ellipse' && rectIoU(s.rect, f.rect) > 0.95 : dist(s.center, (f.circle ?? f.ellipse)!.center) < 0.02,
    );
    const pl = src ? fplan.placements.find((p) => p.sources.includes(src.handle)) : undefined;
    const where = f.rect ? fmtRect(f.rect) : fmtPt((f.circle ?? f.ellipse)!.center);
    if (!src || !pl) {
      const row: ValidationRow = {
        id: '—',
        item: f.label,
        dxf: src ? `outline ${src.handle}: unclassified` : 'not found',
        facts: `${f.type} · ${where}`,
        delta: '',
        status: 'missing',
        note: '',
      };
      furnRows.push(row);
      warn(row);
      continue;
    }
    const room = plan.rooms.find((r) => r.id === pl.roomId);
    const front = `${pl.frame.front.x > 0.5 ? '+x' : pl.frame.front.x < -0.5 ? '−x' : pl.frame.front.y > 0.5 ? '+y' : '−y'}`;
    const extra =
      pl.type === 'sofa' && pl.params.ends
        ? `; ends ${pl.params.ends.minX}/${pl.params.ends.maxX}`
        : pl.type === 'bed'
          ? `; headboard ≤ ${fmt(pl.params.headboardMax ?? 0)} m`
          : '';
    const row: ValidationRow = {
      id: pl.id,
      item: f.label,
      dxf: `${pl.type} (${pl.label})`,
      facts: `${f.type} · ${where}`,
      delta: '',
      status: pl.type === f.type ? 'ok' : 'warn',
      note: `${room?.name ?? '?'}; faces ${front}; ${fmt(pl.frame.w)} × ${fmt(pl.frame.d)} m${extra}`,
    };
    furnRows.push(row);
    warn(row);
  }
  const fromDxf = fplan.placements.filter((p) => p.fromDxf);
  const extras = fplan.placements.filter((p) => !p.fromDxf);
  const counts = new Map<string, number>();
  for (const p of fromDxf) counts.set(p.type, (counts.get(p.type) ?? 0) + 1);
  furnRows.push({
    id: 'X1',
    item: 'All DXF furniture outlines',
    dxf: `${plan.furniture.length} outlines → ${fromDxf.length} items, ${fplan.unclassified.length} unclassified`,
    facts: 'every outline mapped',
    delta: '',
    status: fplan.unclassified.length ? 'warn' : 'ok',
    note: [...counts].map(([k, v]) => `${v} ${k}`).join(', '),
  });
  const extraCounts = new Map<string, number>();
  for (const p of extras) extraCounts.set(p.type, (extraCounts.get(p.type) ?? 0) + 1);
  furnRows.push({
    id: 'X2',
    item: 'Generated extras',
    dxf: `${extras.length} items`,
    facts: '—',
    delta: '',
    status: 'info',
    note: [...extraCounts].map(([k, v]) => `${v} ${k}`).join(', '),
  });
  warn(furnRows[furnRows.length - 2]);
  sections.push({ title: 'Furniture', rows: furnRows });

  // ---- building-level checks ----------------------------------------------------------------
  const checks: ValidationRow[] = [];
  const add = (row: ValidationRow): void => {
    checks.push(row);
    warn(row);
  };
  const wallBox = plan.walls
    .map((w) => ringBBox(w.outer))
    .reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), {
      x0: Infinity,
      y0: Infinity,
      x1: -Infinity,
      y1: -Infinity,
    });
  const W = wallBox.x1 - wallBox.x0;
  const D = wallBox.y1 - wallBox.y0;
  add({
    id: 'B1',
    item: 'Building outer size',
    dxf: `${fmt(W)} × ${fmt(D)} m, origin ${fmtPt({ x: wallBox.x0, y: wallBox.y0 })}`,
    facts: `${fmt(FACTS.building.width)} × ${fmt(FACTS.building.depth)} m, origin 0.00,0.00`,
    delta: `Δ ${fmt(Math.max(Math.abs(W - FACTS.building.width), Math.abs(D - FACTS.building.depth), Math.abs(wallBox.x0), Math.abs(wallBox.y0)), 3)}`,
    status: Math.abs(W - FACTS.building.width) <= tol && Math.abs(D - FACTS.building.depth) <= tol && Math.abs(wallBox.x0) <= tol && Math.abs(wallBox.y0) <= tol ? 'ok' : 'warn',
    note: `with protruding columns: ${fmtRect(plan.bounds, 3)}`,
  });
  const extDepths = [...new Set(plan.openings.filter((o) => o.wallSide !== 'interior').map((o) => fmt(o.gap.depth, 3)))];
  const intDepths = [...new Set(plan.openings.filter((o) => o.wallSide === 'interior').map((o) => fmt(o.gap.depth, 3)))];
  add({
    id: 'B2',
    item: 'Exterior wall thickness',
    dxf: extDepths.join(', ') || '—',
    facts: fmt(FACTS.building.exteriorWall, 3),
    delta: '',
    status: extDepths.length === 1 && Math.abs(parseFloat(extDepths[0]) - FACTS.building.exteriorWall) <= tol ? 'ok' : 'warn',
    note: 'measured at every exterior opening',
  });
  add({
    id: 'B3',
    item: 'Interior wall thickness',
    dxf: intDepths.join(', ') || '—',
    facts: fmt(FACTS.building.interiorWall, 3),
    delta: '',
    status: intDepths.length === 1 && Math.abs(parseFloat(intDepths[0]) - FACTS.building.interiorWall) <= tol ? 'ok' : 'warn',
    note: 'measured at every interior opening',
  });
  const colSizes = [...new Set(plan.columns.map((c) => fmt(c.size, 3)))];
  const onGrid = plan.columns.filter((c) => c.gridRef).length;
  add({
    id: 'B4',
    item: 'Columns',
    dxf: `${plan.columns.length} × ${colSizes.join('/') || '—'} m, ${onGrid} on axis intersections`,
    facts: `${fmt(FACTS.building.column)} × ${fmt(FACTS.building.column)} m at axis intersections`,
    delta: '',
    status: plan.columns.length > 0 && colSizes.length === 1 && Math.abs(parseFloat(colSizes[0]) - FACTS.building.column) <= tol && onGrid === plan.columns.length ? 'ok' : 'warn',
    note: plan.columns.map((c) => c.gridRef ?? c.handle).join(' '),
  });
  const ks = plan.kitchenSplit;
  add({
    id: 'B5',
    item: 'Kitchen zone split',
    dxf: ks ? `${ks.axis} ${ks.kitchenSide === 1 ? '>' : '<'} ${fmt(ks.value)}` : 'none',
    facts: `x > ${fmt(FACTS.kitchenSplitX)}`,
    delta: ks ? `Δ ${fmt(Math.abs(ks.value - FACTS.kitchenSplitX), 3)}` : '',
    status: ks && ks.axis === 'x' && ks.kitchenSide === 1 && Math.abs(ks.value - FACTS.kitchenSplitX) <= tol ? 'ok' : 'warn',
    note: ks?.method ?? '',
  });
  const sp = plan.spawn;
  add({
    id: 'B6',
    item: 'Spawn point',
    dxf: sp ? `${fmtPt(sp.position)} (three ${fmt(sp.position.x)}, ${fmt(-sp.position.y)}), facing ${fmtPt(sp.facing, 0)}` : 'none',
    facts: `${fmtPt(FACTS.spawn)} (three 4.97, −8.30)`,
    delta: sp ? `Δ ${fmt(dist(sp.position, FACTS.spawn), 3)}` : '',
    status: sp && dist(sp.position, FACTS.spawn) <= 0.03 ? 'ok' : 'warn',
    note: `${fmt(CONFIG.spawn.insetFromDoor)} m inside the entrance door`,
  });
  add({
    id: 'B7',
    item: 'North arrow',
    dxf: plan.classification.northArrow ? `north = ${fmtPt(plan.north, 2)}` : 'not found (assuming +y)',
    facts: '—',
    delta: '',
    status: 'info',
    note: 'drives the sun direction',
  });
  const unc = plan.unclassified.length;
  add({
    id: 'B8',
    item: 'Unclassified entities',
    dxf: `${unc}`,
    facts: '0',
    delta: '',
    status: unc === 0 ? 'ok' : 'warn',
    note: unc ? plan.unclassified.map((u) => `${u.entity.dxfType} ${u.entity.handle}: ${u.reason}`).join('; ') : `${load.entities.length} entities, all classified`,
  });
  sections.push({ title: 'Building checks', rows: checks });

  const totals: Record<Status, number> = { ok: 0, warn: 0, missing: 0, extra: 0, info: 0 };
  for (const s of sections) for (const r of s.rows) totals[r.status]++;
  return { kind: 'facts', label: 'vs. reference facts', source: plan.source, sections, warnings: [...new Set([...warnings])], totals };
}

/** True when the reference facts describe this drawing (the sample plan or its fallback). */
export function hasReferenceFacts(load: DxfLoadResult): boolean {
  if (load.source === 'fallback') return true;
  const name = decodeURIComponent(
    load.url
      .split(/[\\/?#]/)
      .filter(Boolean)
      .pop() ?? '',
  ).toLowerCase();
  return name === CONFIG.dxf.file.toLowerCase();
}

/** The right report for the loaded drawing. */
export function reportFor(plan: PlanModel, load: DxfLoadResult): ValidationReport {
  return hasReferenceFacts(load) ? validatePlan(plan, load) : inventoryReport(plan, load);
}

/** Detected items of a drawing without reference facts, with internal consistency checks. */
export function inventoryReport(plan: PlanModel, load: DxfLoadResult): ValidationReport {
  const aTol = CONFIG.tolerance.area;
  const warnings: string[] = [];
  const sections: ValidationSection[] = [];
  const row = (r: Omit<ValidationRow, 'facts' | 'delta'> & Partial<Pick<ValidationRow, 'delta'>>): ValidationRow => ({ facts: '—', delta: '', ...r });

  sections.push({
    title: 'Rooms',
    rows: [...plan.rooms]
      .sort((a, b) => a.index - b.index)
      .map((r) => {
        const d = r.areaText !== undefined ? r.areaText - r.area : 0;
        const bad = r.areaText !== undefined && Math.abs(d) > aTol && !r.exterior;
        if (bad) warnings.push(`${r.name}: area text ${r.areaTextRaw ?? fmt(r.areaText ?? 0)} differs from the computed ${fmt(r.area)} m² — keeping the DXF text for the HUD.`);
        return row({
          id: `R${r.index}`,
          item: r.name,
          dxf: `${fmtRect(r.bbox)} · ${fmt(r.area)} m²`,
          delta: r.areaText !== undefined ? `text ${r.areaTextRaw ?? fmt(r.areaText)}` : 'no area text',
          status: bad ? 'warn' : r.areaText !== undefined ? 'ok' : 'info',
          note: `type ${r.type}${r.exterior ? ' (outdoor)' : ''}; ${r.zones.map((z) => `${z.label}: ${z.floor}`).join(', ')}`,
        });
      }),
  });

  const doors = plan.openings.filter((o): o is DoorOpening => o.kind === 'door');
  sections.push({
    title: 'Doors',
    rows: doors.map((d, i) =>
      row({ id: `D${i + 1}`, item: `${d.doorType} door`, dxf: `hinge ${fmtPt(d.hinge)} / ${fmt(d.width)}`, status: 'ok', note: `${between(plan, d)}; head ${fmt(d.head)} m` }),
    ),
  });
  const windows = plan.openings.filter((o): o is WindowOpening => o.kind === 'window');
  sections.push({
    title: 'Windows',
    rows: windows.map((w, i) =>
      row({
        id: `W${i + 1}`,
        item: `${w.wallSide} window${w.frosted ? ' (frosted)' : ''}`,
        dxf: `${fmt(w.gap.width)} m wide`,
        status: 'ok',
        note: `${regionName(plan, w, w.interiorSign === 1 ? 1 : 0)}; sill ${fmt(w.sill)} / head ${fmt(w.head)}`,
      }),
    ),
  });
  const passages = plan.openings.filter((o): o is PassageOpening => o.kind === 'passage');
  if (passages.length) {
    sections.push({
      title: 'Open passages',
      rows: passages.map((p, i) => row({ id: `P${i + 1}`, item: 'Passage', dxf: `${fmt(p.gap.width)} m (clear ${fmt(p.clearWidth)})`, status: 'ok', note: between(plan, p) })),
    });
  }

  const fp = plan.furniturePlan;
  const fromDxf = fp.placements.filter((p) => p.fromDxf);
  sections.push({
    title: 'Furniture',
    rows: [
      ...fromDxf.map((p) =>
        row({
          id: p.id,
          item: p.label,
          dxf: `${p.type} · ${fmt(p.frame.w)} × ${fmt(p.frame.d)} m`,
          status: 'ok',
          note: plan.rooms.find((r) => r.id === p.roomId)?.name ?? 'no room',
        }),
      ),
      ...fp.unclassified.map((u, i) =>
        row({ id: `U${i + 1}`, item: 'Unrecognised outline', dxf: `${u.source.shape} ${u.source.handle} · ${fmtRect(u.source.rect)}`, status: 'warn', note: u.reason }),
      ),
      row({ id: 'X', item: 'Generated decor', dxf: `${fp.placements.length - fromDxf.length} items`, status: 'info', note: 'rugs, lamps, plants, art, curtains, chairs…' }),
    ],
  });

  const unc = plan.unclassified.length;
  const byLayer = new Map<string, number>();
  for (const u of plan.unclassified) byLayer.set(u.entity.layer, (byLayer.get(u.entity.layer) ?? 0) + 1);
  sections.push({
    title: 'Drawing checks',
    rows: [
      row({ id: 'C1', item: 'Rooms found', dxf: `${plan.rooms.length}`, status: plan.rooms.length ? 'ok' : 'warn', note: 'closed areas between walls with a name text' }),
      row({
        id: 'C2',
        item: 'Openings found',
        dxf: `${doors.length} doors · ${windows.length} windows · ${passages.length} passages`,
        status: plan.openings.length ? 'ok' : 'warn',
        note: '',
      }),
      row({
        id: 'C3',
        item: 'Entrance / spawn',
        dxf: plan.spawn ? fmtPt(plan.spawn.position) : 'not found',
        status: plan.spawn ? 'ok' : 'warn',
        note: plan.spawn ? 'inside the entrance door' : 'starting in the middle of the plan',
      }),
      row({
        id: 'C4',
        item: 'North arrow',
        dxf: plan.classification.northArrow ? `north = ${fmtPt(plan.north, 2)}` : 'not found (assuming +y)',
        status: 'info',
        note: 'drives the sun direction',
      }),
      row({
        id: 'C5',
        item: 'Unclassified entities',
        dxf: `${unc}`,
        status: unc === 0 ? 'ok' : 'warn',
        note: unc ? [...byLayer].map(([l, n]) => `${l}: ${n}`).join(', ') : `${load.entities.length} entities, all classified`,
      }),
    ],
  });

  const totals: Record<Status, number> = { ok: 0, warn: 0, missing: 0, extra: 0, info: 0 };
  for (const s of sections) for (const r of s.rows) totals[r.status]++;
  return { kind: 'inventory', label: 'detected in the DXF (no reference facts)', source: plan.source, sections, warnings: [...new Set(warnings)], totals };
}

// ---------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------

const COLUMNS: (keyof ValidationRow)[] = ['id', 'item', 'dxf', 'facts', 'delta', 'note'];

/** Plain-text table (terminal / console). */
export function formatSection(s: ValidationSection): string {
  const rows = s.rows.map((r) => [`${STATUS_ICON[r.status]}`, ...COLUMNS.map((c) => String(r[c]))]);
  const head = ['', 'ID', 'Item', 'DXF', 'Facts', 'Δ', 'Note'];
  const widths = head.map((h, i) => Math.min(i === 6 ? 70 : 48, Math.max(h.length, ...rows.map((r) => r[i].length))));
  const cut = (v: string, w: number): string => (v.length > w ? `${v.slice(0, w - 1)}…` : v.padEnd(w));
  const line = (cells: string[]): string => cells.map((c, i) => cut(c, widths[i])).join(' │ ');
  const sep = widths.map((w) => '─'.repeat(w)).join('─┼─');
  return [`■ ${s.title}`, line(head), sep, ...rows.map(line)].join('\n');
}

export function formatReport(r: ValidationReport): string {
  const t = r.totals;
  const header = `Validation ${r.label} — source: ${r.source.toUpperCase()} — ✓ ${t.ok}  ⚠ ${t.warn}  ✗ ${t.missing}  + ${t.extra}`;
  const warn = r.warnings.length ? ['', 'Warnings (DXF is trusted):', ...r.warnings.map((w) => `  ⚠ ${w}`)].join('\n') : '';
  return [header, '', ...r.sections.map(formatSection).flatMap((s) => [s, '']), warn].join('\n');
}

/** Browser console output: one console.table per section plus warnings. */
export function logReport(r: ValidationReport): void {
  const t = r.totals;
  console.log(`%c[validate] ✓ ${t.ok}  ⚠ ${t.warn}  ✗ ${t.missing}  + ${t.extra}  (source: ${r.source})`, 'font-weight:bold');
  for (const s of r.sections) {
    console.log(`[validate] ${s.title}`);
    console.table(
      Object.fromEntries(
        s.rows.map((row, i) => [
          `${STATUS_ICON[row.status]} ${row.id === '—' ? `#${i + 1}` : row.id}`,
          { item: row.item, dxf: row.dxf, facts: row.facts, delta: row.delta, note: row.note },
        ]),
      ),
    );
  }
  for (const w of r.warnings) console.warn(`[validate] ${w}`);
}
