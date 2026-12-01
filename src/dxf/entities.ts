/**
 * Normalised DXF entities: a small typed union decoupled from dxf-parser's loose typings.
 * All coordinates are in metres (scaled by $INSUNITS on load).
 */
import { arcPoints, ellipsePoints, type Vec2 } from '../plan/geom';

interface DxfBase {
  handle: string;
  layer: string;
  /** Raw DXF entity name, e.g. "LWPOLYLINE". */
  dxfType: string;
}

export interface DxfLine extends DxfBase {
  kind: 'line';
  a: Vec2;
  b: Vec2;
}
export interface DxfPolylineVertex {
  x: number;
  y: number;
  /** tan(θ/4) of the arc to the next vertex; 0 = straight. */
  bulge: number;
}
export interface DxfPolyline extends DxfBase {
  kind: 'polyline';
  vertices: DxfPolylineVertex[];
  closed: boolean;
  /** Vertices with bulges tessellated (no repeated closing point). */
  points: Vec2[];
}
export interface DxfArc extends DxfBase {
  kind: 'arc';
  center: Vec2;
  radius: number;
  /** Radians, counter-clockwise from start to end. */
  startAngle: number;
  endAngle: number;
}
export interface DxfCircle extends DxfBase {
  kind: 'circle';
  center: Vec2;
  radius: number;
}
export interface DxfEllipse extends DxfBase {
  kind: 'ellipse';
  center: Vec2;
  /** Major axis end point relative to the centre. */
  majorAxis: Vec2;
  ratio: number;
  startParam: number;
  endParam: number;
}
export interface DxfText extends DxfBase {
  kind: 'text';
  position: Vec2;
  text: string;
  height: number;
  rotationDeg: number;
}
export interface DxfHatch extends DxfBase {
  kind: 'hatch';
  pattern: string;
  solid: boolean;
  loops: Vec2[][];
  parseError?: string;
}
export interface DxfDimension extends DxfBase {
  kind: 'dimension';
  points: Vec2[];
  text: string;
}
/** Anything the loader understood only partially (INSERT, POINT, unknown types…). */
export interface DxfUnsupported extends DxfBase {
  kind: 'unsupported';
  anchor: Vec2 | null;
  note: string;
}

export type DxfEntity = DxfLine | DxfPolyline | DxfArc | DxfCircle | DxfEllipse | DxfText | DxfHatch | DxfDimension | DxfUnsupported;

/**
 * Linework of an entity as polylines (for debug drawing and the minimap). Texts become their
 * approximate bounding box, points become a small cross.
 */
export function entityLinework(e: DxfEntity, segmentsPerQuarter = 12): Vec2[][] {
  switch (e.kind) {
    case 'line':
      return [[e.a, e.b]];
    case 'polyline':
      return [e.closed && e.points.length > 2 ? [...e.points, e.points[0]] : e.points];
    case 'arc':
      return [arcPoints(e.center, e.radius, e.startAngle, e.endAngle, segmentsPerQuarter)];
    case 'circle':
      return [arcPoints(e.center, e.radius, 0, 2 * Math.PI, segmentsPerQuarter)];
    case 'ellipse':
      return [ellipsePoints(e.center, e.majorAxis, e.ratio, e.startParam, e.endParam, segmentsPerQuarter)];
    case 'text': {
      const w = Math.max(e.height, e.text.length * e.height * 0.62);
      const h = e.height;
      const { x, y } = e.position;
      return [
        [
          { x: x - w / 2, y: y - h / 2 },
          { x: x + w / 2, y: y - h / 2 },
          { x: x + w / 2, y: y + h / 2 },
          { x: x - w / 2, y: y + h / 2 },
          { x: x - w / 2, y: y - h / 2 },
        ],
      ];
    }
    case 'hatch':
      return e.loops.map((l) => (l.length > 2 ? [...l, l[0]] : l));
    case 'dimension':
      return e.points.length > 1 ? [e.points] : [];
    case 'unsupported': {
      if (!e.anchor) return [];
      const s = 0.15;
      const { x, y } = e.anchor;
      return [
        [
          { x: x - s, y: y - s },
          { x: x + s, y: y + s },
        ],
        [
          { x: x - s, y: y + s },
          { x: x + s, y: y - s },
        ],
      ];
    }
  }
}

/** A representative point of an entity (for reports and debug markers). */
export function entityAnchor(e: DxfEntity): Vec2 | null {
  switch (e.kind) {
    case 'line':
      return e.a;
    case 'polyline':
      return e.points[0] ?? null;
    case 'arc':
    case 'circle':
    case 'ellipse':
      return e.center;
    case 'text':
      return e.position;
    case 'hatch':
      return e.loops[0]?.[0] ?? null;
    case 'dimension':
      return e.points[0] ?? null;
    case 'unsupported':
      return e.anchor;
  }
}
