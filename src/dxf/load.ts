/**
 * DXF loading: fetch → dxf-parser (+ custom HATCH handler) → normalised entities grouped by layer.
 * A raw census of the ENTITIES section is compared with what the parser returned, so an entity
 * type the parser cannot read is reported (and later drawn red) instead of disappearing.
 * Block references (INSERT) are expanded into their transformed entities (see blocks.ts).
 */
import * as dxfParserModule from 'dxf-parser';
import { CONFIG } from '../config';
import { bulgePoints, type Vec2 } from '../plan/geom';
import { type Affine, compose, insertTransform, MIRROR_X, transformEntity } from './blocks';
import type { DxfEntity, DxfPolylineVertex } from './entities';
import { synthesizeEntitiesFromFacts } from './fallback';
import { HatchEntityHandler, type ParsedHatch } from './hatch';
import { matchLayer } from './layers';

export interface RawEntityRef {
  handle: string;
  layer: string;
  type: string;
  anchor: Vec2 | null;
}
export interface LayerCount {
  layer: string;
  counts: Record<string, number>;
  total: number;
}
export interface DxfLoadResult {
  source: 'dxf' | 'fallback';
  url: string;
  acadVersion: string;
  units: { insUnits: number; scale: number; name: string };
  entities: DxfEntity[];
  byLayer: Map<string, DxfEntity[]>;
  layerCounts: LayerCount[];
  /** Entities present in the file that the parser did not return (logged, drawn red). */
  unparsed: RawEntityRef[];
  messages: string[];
}

const UNIT_SCALE: Record<number, [number, string]> = {
  1: [0.0254, 'inches'],
  2: [0.3048, 'feet'],
  4: [0.001, 'millimetres'],
  5: [0.01, 'centimetres'],
  6: [1, 'metres'],
  7: [1000, 'kilometres'],
  10: [0.9144, 'yards'],
  14: [0.1, 'decimetres'],
};

/** Sub-entities that dxf-parser folds into their parent. */
const SUB_ENTITIES = new Set(['VERTEX', 'SEQEND', 'ATTRIB']);

type DxfParserCtor = typeof dxfParserModule.DxfParser;

/**
 * dxf-parser ships an ESM build (default + named export) and a UMD bundle; depending on the
 * loader (Vite, Node, tsx) the constructor shows up under a different key.
 */
function parserConstructor(): DxfParserCtor {
  const m = dxfParserModule as unknown as Record<string, unknown>;
  const nested = (m.default ?? {}) as Record<string, unknown>;
  for (const c of [m.DxfParser, m.default, nested.DxfParser, nested.default]) {
    if (typeof c === 'function') return c as DxfParserCtor;
  }
  throw new Error('dxf-parser: no parser constructor found in the module exports');
}

// ---------------------------------------------------------------------------------------------
// Raw census
// ---------------------------------------------------------------------------------------------

function censusEntities(text: string, scale: number): RawEntityRef[] {
  const lines = text.split(/\r?\n/);
  const out: RawEntityRef[] = [];
  let inEntities = false;
  let cur: (RawEntityRef & { x?: number }) | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    const value = lines[i + 1].trim();
    if (code === 0) {
      if (cur && !SUB_ENTITIES.has(cur.type)) out.push(cur);
      cur = null;
      if (value === 'ENDSEC') {
        if (inEntities) break;
        continue;
      }
      if (value === 'SECTION') {
        const nextCode = parseInt(lines[i + 2]?.trim() ?? '', 10);
        if (nextCode === 2 && lines[i + 3]?.trim() === 'ENTITIES') inEntities = true;
        continue;
      }
      if (inEntities) cur = { handle: '', layer: '0', type: value, anchor: null };
      continue;
    }
    if (!cur) continue;
    if (code === 5) cur.handle = value;
    else if (code === 8) cur.layer = value;
    else if (code === 10 && cur.x === undefined) cur.x = parseFloat(value) * scale;
    else if (code === 20 && cur.x !== undefined && !cur.anchor) cur.anchor = { x: cur.x, y: parseFloat(value) * scale };
  }
  return out.map(({ handle, layer, type, anchor }) => ({ handle, layer, type, anchor }));
}

function readInsUnits(text: string): number {
  const m = /\$INSUNITS\s*\r?\n\s*70\s*\r?\n\s*(-?\d+)/.exec(text);
  return m ? parseInt(m[1], 10) : 0;
}
function readAcadVersion(text: string): string {
  const m = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(\S+)/.exec(text);
  return m ? m[1] : 'unknown';
}

// ---------------------------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------------------------

type Loose = Record<string, unknown>;

const num = (o: Loose, k: string, d = 0): number => {
  const v = o[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
};
const pt = (o: Loose, k: string, s: number): Vec2 | null => {
  const v = o[k] as Loose | undefined;
  if (!v || typeof v !== 'object') return null;
  return { x: num(v, 'x') * s, y: num(v, 'y') * s };
};

export function decodeDxfText(s: string): string {
  return s
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%%/g, '%');
}
function stripMText(s: string): string {
  return decodeDxfText(s)
    .replace(/\\P/g, '\n')
    .replace(/\\[ACcFfHhLlOoKkQqTtWw][^;\\{}]*;?/g, '')
    .replace(/\\S([^;]*);/g, '$1')
    .replace(/[{}]/g, '')
    .trim();
}

function normalise(raw: Loose, scale: number, seg: number): DxfEntity {
  const dxfType = String(raw.type ?? 'UNKNOWN');
  const base = { handle: String(raw.handle ?? ''), layer: String(raw.layer ?? '0'), dxfType };
  switch (dxfType) {
    case 'LINE': {
      const vs = (raw.vertices as Loose[] | undefined) ?? [];
      if (vs.length >= 2) {
        return { ...base, kind: 'line', a: { x: num(vs[0], 'x') * scale, y: num(vs[0], 'y') * scale }, b: { x: num(vs[1], 'x') * scale, y: num(vs[1], 'y') * scale } };
      }
      break;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      if (raw.isPolyfaceMesh || raw.isPolygonMesh) break;
      const vs = ((raw.vertices as Loose[] | undefined) ?? []).map((v): DxfPolylineVertex => ({ x: num(v, 'x') * scale, y: num(v, 'y') * scale, bulge: num(v, 'bulge') }));
      const closed = raw.shape === true;
      // Drop a repeated closing vertex: closedness is carried by the flag.
      if (closed && vs.length > 2) {
        const a = vs[0];
        const b = vs[vs.length - 1];
        if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) vs.pop();
      }
      const points: Vec2[] = [];
      vs.forEach((v, i) => {
        if (i === 0) points.push({ x: v.x, y: v.y });
        const next = i < vs.length - 1 ? vs[i + 1] : closed ? vs[0] : null;
        if (!next) return;
        const seg2 = bulgePoints(v, next, v.bulge, seg);
        points.push(...(i < vs.length - 1 ? seg2 : seg2.slice(0, -1)));
      });
      return { ...base, kind: 'polyline', vertices: vs, closed, points };
    }
    case 'ARC': {
      const c = pt(raw, 'center', scale);
      if (c) return { ...base, kind: 'arc', center: c, radius: num(raw, 'radius') * scale, startAngle: num(raw, 'startAngle'), endAngle: num(raw, 'endAngle') };
      break;
    }
    case 'CIRCLE': {
      const c = pt(raw, 'center', scale);
      if (c) return { ...base, kind: 'circle', center: c, radius: num(raw, 'radius') * scale };
      break;
    }
    case 'ELLIPSE': {
      const c = pt(raw, 'center', scale);
      const m = pt(raw, 'majorAxisEndPoint', scale);
      if (c && m) {
        return {
          ...base,
          kind: 'ellipse',
          center: c,
          majorAxis: m,
          ratio: num(raw, 'axisRatio', 1),
          startParam: num(raw, 'startAngle'),
          endParam: num(raw, 'endAngle', 2 * Math.PI),
        };
      }
      break;
    }
    case 'TEXT': {
      const aligned = num(raw, 'halign') !== 0 || num(raw, 'valign') !== 0;
      const p = (aligned ? pt(raw, 'endPoint', scale) : null) ?? pt(raw, 'startPoint', scale);
      if (p)
        return { ...base, kind: 'text', position: p, text: decodeDxfText(String(raw.text ?? '')), height: num(raw, 'textHeight', 0.2) * scale, rotationDeg: num(raw, 'rotation') };
      break;
    }
    case 'MTEXT': {
      const p = pt(raw, 'position', scale);
      if (p) return { ...base, kind: 'text', position: p, text: stripMText(String(raw.text ?? '')), height: num(raw, 'height', 0.2) * scale, rotationDeg: num(raw, 'rotation') };
      break;
    }
    case 'HATCH': {
      const h = raw as unknown as ParsedHatch;
      return {
        ...base,
        kind: 'hatch',
        pattern: h.patternName,
        solid: h.solid,
        loops: h.loops.map((l) => l.map((p) => ({ x: p.x * scale, y: p.y * scale }))),
        ...(h.parseError ? { parseError: h.parseError } : {}),
      };
    }
    case 'DIMENSION': {
      const keys = ['linearOrAngularPoint1', 'linearOrAngularPoint2', 'anchorPoint', 'middleOfText'];
      const points = keys.map((k) => pt(raw, k, scale)).filter((p): p is Vec2 => p !== null);
      return { ...base, kind: 'dimension', points, text: String(raw.text ?? '') };
    }
    case 'SOLID':
    case '3DFACE': {
      const vs = ((raw.points ?? raw.vertices) as Loose[] | undefined) ?? [];
      const points = vs.map((v) => ({ x: num(v, 'x') * scale, y: num(v, 'y') * scale }));
      if (points.length >= 3) {
        // SOLID stores its corners in "Z" order (1,2,4,3).
        if (dxfType === 'SOLID' && points.length === 4) [points[2], points[3]] = [points[3], points[2]];
        return { ...base, kind: 'polyline', vertices: points.map((p) => ({ ...p, bulge: 0 })), closed: true, points };
      }
      break;
    }
    case 'SPLINE': {
      const vs = ((raw.fitPoints ?? raw.controlPoints) as Loose[] | undefined) ?? [];
      const points = vs.map((v) => ({ x: num(v, 'x') * scale, y: num(v, 'y') * scale }));
      if (points.length >= 2) return { ...base, kind: 'polyline', vertices: points.map((p) => ({ ...p, bulge: 0 })), closed: raw.closed === true, points };
      break;
    }
    default:
      break;
  }
  const anchor = pt(raw, 'position', scale) ?? pt(raw, 'center', scale) ?? pt(raw, 'startPoint', scale);
  return { ...base, kind: 'unsupported', anchor, note: `entity type ${dxfType} is not interpreted` };
}

// ---------------------------------------------------------------------------------------------
// Block expansion
// ---------------------------------------------------------------------------------------------

interface RawBlock {
  name?: string;
  position?: { x?: number; y?: number };
  entities?: Loose[];
}

interface ExpandCtx {
  blocks: Record<string, RawBlock>;
  scale: number;
  seg: number;
  stats: { inserts: number; entities: number; missing: Set<string>; consumed: Set<string> };
}

/** Normalise one raw entity, honouring a downward extrusion (mirrored object coordinates). */
function normaliseOcs(raw: Loose, scale: number, seg: number): DxfEntity {
  const e = normalise(raw, scale, seg);
  const ez = num(raw, 'extrusionDirectionZ', 1);
  const ezPoint = raw.extrusionDirection ? num(raw.extrusionDirection as Loose, 'z', 1) : 1;
  return ez < 0 || ezPoint < 0 ? transformEntity(e, MIRROR_X, seg) : e;
}

/**
 * Normalise raw entities; an INSERT is replaced by its block's entities transformed by
 * `parent` ∘ insert transform. Block entities on layer "0" inherit the INSERT's layer.
 */
function expand(list: Loose[], parent: Affine | null, layer: string | null, depth: number, prefix: string, ctx: ExpandCtx): DxfEntity[] {
  const out: DxfEntity[] = [];
  list.forEach((raw, i) => {
    const type = String(raw.type ?? '');
    // Attribute templates / values carry no plan geometry.
    if (type === 'ATTDEF' || type === 'ATTRIB') return;
    const ownLayer = String(raw.layer ?? '0');
    const effLayer = layer && (ownLayer === '0' || ownLayer === '') ? layer : ownLayer;
    if (type === 'INSERT') {
      const name = String(raw.name ?? '');
      const blk = ctx.blocks[name];
      if (!blk || depth > 8) {
        if (!blk) ctx.stats.missing.add(name);
        out.push(placed({ ...normalise(raw, ctx.scale, ctx.seg), layer: effLayer }, parent, prefix, i, ctx.seg));
        return;
      }
      const sc = ctx.scale;
      const at = (raw.position ?? {}) as Loose;
      const pos = { x: num(at, 'x') * sc, y: num(at, 'y') * sc };
      const base = { x: (blk.position?.x ?? 0) * sc, y: (blk.position?.y ?? 0) * sc };
      const sx = num(raw, 'xScale', 1) || 1;
      const sy = num(raw, 'yScale', 1) || 1;
      let m = insertTransform(pos, base, sx, sy, (num(raw, 'rotation') * Math.PI) / 180);
      const ez = raw.extrusionDirection ? num(raw.extrusionDirection as Loose, 'z', 1) : 1;
      if (ez < 0) m = compose(MIRROR_X, m);
      const handle = String(raw.handle ?? '');
      if (!parent) ctx.stats.consumed.add(handle);
      ctx.stats.inserts++;
      const inner = expand(blk.entities ?? [], parent ? compose(parent, m) : m, effLayer, depth + 1, `${prefix}${handle || i}/`, ctx);
      ctx.stats.entities += inner.length;
      out.push(...inner);
      return;
    }
    out.push(placed({ ...normaliseOcs(raw, ctx.scale, ctx.seg), layer: effLayer }, parent, prefix, i, ctx.seg));
  });
  return out;
}

/** Entity inside a block: transformed, with a unique handle (insert handle / index). */
function placed(e: DxfEntity, m: Affine | null, prefix: string, i: number, seg: number): DxfEntity {
  if (!m) return e;
  return { ...transformEntity(e, m, seg), handle: `${prefix}${e.handle || i}` };
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

function groupByLayer(entities: DxfEntity[]): { byLayer: Map<string, DxfEntity[]>; layerCounts: LayerCount[] } {
  const byLayer = new Map<string, DxfEntity[]>();
  for (const e of entities) {
    const list = byLayer.get(e.layer) ?? [];
    list.push(e);
    byLayer.set(e.layer, list);
  }
  const layerCounts = [...byLayer.entries()]
    .map(([layer, list]) => {
      const counts: Record<string, number> = {};
      for (const e of list) counts[e.dxfType] = (counts[e.dxfType] ?? 0) + 1;
      return { layer, counts, total: list.length };
    })
    .sort((a, b) => a.layer.localeCompare(b.layer));
  return { byLayer, layerCounts };
}

export function parseDxfText(text: string, url: string): DxfLoadResult {
  const messages: string[] = [];
  const insUnits = readInsUnits(text);
  const effUnits = insUnits === 0 ? CONFIG.dxf.assumeInsUnits : insUnits;
  const [scale, unitName] = UNIT_SCALE[effUnits] ?? [1, `code ${effUnits} (treated as metres)`];
  if (insUnits === 0) messages.push(`$INSUNITS is unitless — assuming ${unitName}.`);
  if (!UNIT_SCALE[effUnits]) messages.push(`Unknown $INSUNITS ${insUnits} — treating drawing units as metres.`);

  const Parser = parserConstructor();
  const parser = new Parser();
  parser.registerEntityHandler(HatchEntityHandler as unknown as Parameters<InstanceType<DxfParserCtor>['registerEntityHandler']>[0]);
  const dxf = parser.parseSync(text);
  if (!dxf) throw new Error('dxf-parser returned no data');

  const seg = CONFIG.dxf.arcSegmentsPerQuarter;
  const blocks = (dxf as unknown as { blocks?: Record<string, RawBlock> }).blocks ?? {};
  const stats = { inserts: 0, entities: 0, missing: new Set<string>(), consumed: new Set<string>() };
  const entities = expand(dxf.entities as unknown as Loose[], null, null, 0, '', { blocks, scale, seg, stats });
  if (stats.inserts) messages.push(`Expanded ${stats.inserts} block reference(s) into ${stats.entities} entities.`);
  for (const name of stats.missing) messages.push(`Block "${name}" is referenced but not defined — the reference is drawn red.`);
  for (const e of entities) {
    if (e.kind === 'hatch' && e.parseError) messages.push(`HATCH ${e.handle} on ${e.layer}: boundary not fully parsed (${e.parseError}).`);
  }

  const parsedHandles = new Set([...entities.map((e) => e.handle), ...stats.consumed]);
  const unparsed = censusEntities(text, scale).filter((r) => r.handle && !parsedHandles.has(r.handle));
  for (const u of unparsed) messages.push(`${u.type} ${u.handle} on ${u.layer} was skipped by the parser.`);

  const { byLayer, layerCounts } = groupByLayer(entities);
  for (const l of layerCounts) {
    const m = matchLayer(l.layer);
    if (m?.how === 'keyword') messages.push(`Layer "${l.layer}" → ${m.role} (keyword "${m.keyword}").`);
    else if (!m) messages.push(`Layer "${l.layer}" has no role — its ${l.total} entities are drawn red.`);
  }
  return { source: 'dxf', url, acadVersion: readAcadVersion(text), units: { insUnits, scale, name: unitName }, entities, byLayer, layerCounts, unparsed, messages };
}

/** Build a load result from the reference facts (used when the DXF is missing or unreadable). */
export function fallbackLoadResult(reason: string): DxfLoadResult {
  const entities = synthesizeEntitiesFromFacts();
  const { byLayer, layerCounts } = groupByLayer(entities);
  return {
    source: 'fallback',
    url: '(reference facts)',
    acadVersion: 'n/a',
    units: { insUnits: 6, scale: 1, name: 'metres' },
    entities,
    byLayer,
    layerCounts,
    unparsed: [],
    messages: [`DXF unavailable (${reason}) — geometry synthesised from the reference facts.`],
  };
}

/**
 * Fetch and parse a DXF. `allowFallback`: when the file cannot be used, build the sample plan
 * from the reference facts instead of failing (only meaningful for the sample drawing itself).
 */
export async function loadDxf(url: string, allowFallback = true): Promise<DxfLoadResult> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const text = await res.text();
    if (!/^\s*0\s*\r?\n\s*SECTION/i.test(text)) throw new Error(`${url} is not an ASCII DXF file`);
    const result = parseDxfText(text, url);
    if (!result.entities.some((e) => matchLayer(e.layer)?.role === 'walls')) {
      const words = CONFIG.dxf.layerKeywords.find(([r]) => r === 'walls')?.[1].join(', ') ?? '';
      throw new Error(`no wall entities: no layer is named ${CONFIG.dxf.layers.walls.join(' / ')} or contains a wall keyword (${words})`);
    }
    return result;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[dxf] ${reason}`);
    if (!allowFallback) throw new Error(reason);
    return fallbackLoadResult(reason);
  }
}

/** Console report: entity counts per layer. */
export function logLayerCounts(r: DxfLoadResult): void {
  const types = [...new Set(r.layerCounts.flatMap((l) => Object.keys(l.counts)))].sort();
  const rows: Record<string, Record<string, number | string>> = {};
  for (const l of r.layerCounts) {
    const row: Record<string, number | string> = {};
    for (const t of types) row[t] = l.counts[t] ?? '';
    row.total = l.total;
    rows[l.layer] = row;
  }
  console.log(`[dxf] ${r.url} — ${r.source === 'dxf' ? `${r.acadVersion}, units: ${r.units.name}` : 'FALLBACK'} — ${r.entities.length} entities`);
  console.table(rows);
  for (const m of r.messages) console.warn(`[dxf] ${m}`);
}
