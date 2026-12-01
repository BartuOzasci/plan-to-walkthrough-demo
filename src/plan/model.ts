/**
 * The analysed floor plan: what the 3D builders consume. Plan (DXF) coordinates, metres.
 */
import type { FinishBand, MaterialKey, RoomType } from '../config';
import type { AxisSource, Classification, DoorSymbol, FurnitureSource, SectionMark, Unclassified, WindowSymbol } from '../dxf/classify';
import type { FurniturePlan } from './furniture';
import type { Gap } from './gaps';
import { type Poly, pointInPoly, type Rect, type Ring, type Vec2 } from './geom';

export type RegionRef = { kind: 'room'; roomId: string } | { kind: 'outside' };

export interface Zone {
  id: string;
  label: string;
  type: RoomType;
  polys: Poly[];
  floor: MaterialKey;
}

export interface Room {
  id: string;
  /** 1-based order of the room labels in the DXF (teleport keys). */
  index: number;
  name: string;
  type: RoomType;
  poly: Poly;
  /** Computed floor area (m²). */
  area: number;
  /** Area written in the DXF text, if any. */
  areaText?: number;
  areaTextRaw?: string;
  labelPos: Vec2;
  bbox: Rect;
  /** Outdoor room (balcony). */
  exterior: boolean;
  zones: Zone[];
  wallFinish: FinishBand[];
  textHandles: string[];
}

export type DoorType = 'interior' | 'entrance' | 'balcony';
export type WallSide = 'N' | 'S' | 'E' | 'W' | 'interior';

export interface OpeningSide {
  region: RegionRef;
  /** −1: the side at w < 0 of the gap frame, +1: the side at w > depth. */
  sign: 1 | -1;
}

interface OpeningBase {
  id: string;
  gap: Gap;
  /** [side at −v, side at +v]. */
  sides: [OpeningSide, OpeningSide];
  /** Wall pieces that fill the opening (below a sill, above a head). */
  fills: { z0: number; z1: number }[];
  wallSide: WallSide;
  /** Depth (along v from the gap origin) where interior and exterior reveal finishes meet. */
  splitDepth: number;
}
export interface WindowOpening extends OpeningBase {
  kind: 'window';
  symbol: WindowSymbol;
  roomId: string | null;
  sill: number;
  head: number;
  frosted: boolean;
  /** Offset along v of the glass / frame centre plane. */
  framePlane: number;
  /** Sign (along v) of the interior side. */
  interiorSign: 1 | -1;
}
export interface DoorOpening extends OpeningBase {
  kind: 'door';
  symbol: DoorSymbol;
  doorType: DoorType;
  head: number;
  hinge: Vec2;
  closedAngle: number;
  openAngle: number;
  sweep: number;
  width: number;
  /** Sign (along v) of the side the leaf swings into. */
  swingSign: 1 | -1;
  /** Sign of the interior side for exterior doors (entrance / balcony). */
  interiorSign: 1 | -1;
}
export interface PassageOpening extends OpeningBase {
  kind: 'passage';
  head: number;
  /** Clear width left by protruding columns. */
  clearWidth: number;
  obstructions: string[];
}
export type Opening = WindowOpening | DoorOpening | PassageOpening;

export interface Column {
  handle: string;
  ring: Ring;
  rect: Rect;
  size: number;
  gridRef?: string;
}

export interface BalconyModel {
  slab: Poly;
  deck: Poly;
  parapet: Poly[];
  /** Centre line of the parapet strip (open polyline along the railing). */
  railPath: Vec2[];
  roomId: string | null;
}

export interface KitchenSplit {
  roomId: string;
  axis: 'x' | 'y';
  value: number;
  /** Which side of the split is the kitchen. */
  kitchenSide: 1 | -1;
  method: string;
}

export interface PlanModel {
  source: 'dxf' | 'fallback';
  walls: Poly[];
  columns: Column[];
  /** union(walls, columns). */
  solids: Poly[];
  /** Building outline (walls ∪ openings ∪ rooms ∪ columns). */
  envelope: Poly[];
  bounds: Rect;
  rooms: Room[];
  openings: Opening[];
  balcony: BalconyModel | null;
  furniture: FurnitureSource[];
  axes: AxisSource[];
  sections: SectionMark[];
  /** Unit vector of north in plan coordinates. */
  north: Vec2;
  spawn: { position: Vec2; facing: Vec2 } | null;
  kitchenSplit: KitchenSplit | null;
  title: string;
  /** Furniture classified from the DXF plus generated extras. */
  furniturePlan: FurniturePlan;
  classification: Classification;
  warnings: string[];
  /** Everything that could not be classified or matched (drawn red). */
  unclassified: Unclassified[];
}

export function roomById(plan: PlanModel, id: string): Room | undefined {
  return plan.rooms.find((r) => r.id === id);
}

/** Room containing a plan point (interior rooms first, then the balcony). */
export function roomAt(plan: PlanModel, p: Vec2): Room | undefined {
  return plan.rooms.find((r) => !r.exterior && pointInPoly(p, r.poly)) ?? plan.rooms.find((r) => r.exterior && pointInPoly(p, r.poly));
}

/** Room and zone (e.g. the kitchen part of an open-plan living room) containing a plan point. */
export function zoneAt(plan: PlanModel, p: Vec2): { room: Room; zone: Zone } | undefined {
  const room = roomAt(plan, p);
  if (!room) return undefined;
  const zone = room.zones.find((z) => z.polys.some((q) => pointInPoly(p, q))) ?? room.zones[0];
  return zone ? { room, zone } : undefined;
}
