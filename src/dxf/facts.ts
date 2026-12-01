/**
 * Reference facts from the project brief. They are NOT used to build geometry when the DXF is
 * readable — only to validate what was parsed, and as a fallback when the DXF is unavailable.
 */
import type { Rect, Vec2 } from '../plan/geom';

export type FactDoorType = 'entrance' | 'interior' | 'balcony';

export interface FactRoom {
  name: string;
  /** Interior clear boxes; their union is the room. */
  boxes: Rect[];
}
export interface FactDoor {
  id: string;
  label: string;
  hinge: Vec2;
  width: number;
  type: FactDoorType;
}
export interface FactWindow {
  id: string;
  label: string;
  room: string;
  /** The wall line: `fixed` coordinate equals `at` (outer face), the opening spans `from`–`to` on the other axis. */
  fixed: 'x' | 'y';
  at: number;
  from: number;
  to: number;
  frosted?: boolean;
}
export interface FactFurniture {
  label: string;
  /** Expected furniture type after classification. */
  type: string;
  rect?: Rect;
  circle?: { center: Vec2; radius: number };
  ellipse?: { center: Vec2 };
}

const r = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });

export const FACTS = {
  building: { width: 12.0, depth: 9.0, exteriorWall: 0.25, interiorWall: 0.1, column: 0.3 },
  rooms: [
    { name: 'SALON + MUTFAK', boxes: [r(0.25, 0.25, 11.75, 4.75)] },
    { name: 'YATAK ODASI 1', boxes: [r(0.25, 4.85, 4.2, 8.75)] },
    { name: 'HOL', boxes: [r(4.3, 4.85, 5.6, 8.75), r(5.6, 4.85, 11.75, 5.95)] },
    { name: 'BANYO', boxes: [r(5.7, 6.05, 8.0, 8.75)] },
    { name: 'YATAK ODASI 2', boxes: [r(8.1, 6.05, 11.75, 8.75)] },
    { name: 'BALKON', boxes: [r(0.8, -1.5, 7.2, 0)] },
  ] as FactRoom[],
  /** Kitchen zone of the open-plan living room: x > 7.9. */
  kitchenSplitX: 7.9,
  passage: { label: 'Hall ↔ salon passage', between: ['HOL', 'SALON + MUTFAK'] as [string, string], rect: r(4.3, 4.75, 5.6, 4.85), width: 1.3 },
  doors: [
    { id: 'entrance', label: 'Entrance (steel)', hinge: { x: 4.5, y: 8.75 }, width: 0.95, type: 'entrance' },
    { id: 'bedroom1', label: 'Bedroom 1', hinge: { x: 4.2, y: 8.15 }, width: 0.85, type: 'interior' },
    { id: 'bathroom', label: 'Bathroom', hinge: { x: 6.2, y: 6.05 }, width: 0.75, type: 'interior' },
    { id: 'bedroom2', label: 'Bedroom 2', hinge: { x: 9.45, y: 6.05 }, width: 0.85, type: 'interior' },
    { id: 'balcony', label: 'Balcony (glazed)', hinge: { x: 5.85, y: 0.0 }, width: 0.95, type: 'balcony' },
  ] as FactDoor[],
  windows: [
    { id: 'w-salon-1', label: 'Salon south 1', room: 'SALON + MUTFAK', fixed: 'y', at: 0, from: 1.1, to: 3.9 },
    { id: 'w-salon-2', label: 'Salon south 2', room: 'SALON + MUTFAK', fixed: 'y', at: 0, from: 4.6, to: 5.6 },
    { id: 'w-kitchen-s', label: 'Kitchen south', room: 'SALON + MUTFAK', fixed: 'y', at: 0, from: 8.4, to: 10.6 },
    { id: 'w-kitchen-e', label: 'Kitchen east', room: 'SALON + MUTFAK', fixed: 'x', at: 12, from: 1.6, to: 3.2 },
    { id: 'w-bed1-w', label: 'Bedroom 1 west', room: 'YATAK ODASI 1', fixed: 'x', at: 0, from: 5.9, to: 7.9 },
    { id: 'w-bed1-n', label: 'Bedroom 1 north', room: 'YATAK ODASI 1', fixed: 'y', at: 9, from: 1.1, to: 3.3 },
    { id: 'w-bed2-n', label: 'Bedroom 2 north', room: 'YATAK ODASI 2', fixed: 'y', at: 9, from: 9.0, to: 11.0 },
    { id: 'w-bed2-e', label: 'Bedroom 2 east', room: 'YATAK ODASI 2', fixed: 'x', at: 12, from: 6.9, to: 8.3 },
    { id: 'w-bath', label: 'Bathroom (frosted)', room: 'BANYO', fixed: 'y', at: 9, from: 6.4, to: 7.3, frosted: true },
  ] as FactWindow[],
  /** Spawn just inside the entrance door, plan coordinates (three.js ≈ 4.97, −8.3). */
  spawn: { x: 4.97, y: 8.3 },
  balcony: { slab: r(0.8, -1.5, 7.2, 0), parapet: 0.1 },
  furniture: [
    { label: 'L sofa (long)', type: 'sofa', rect: r(0.55, 0.55, 3.35, 1.45) },
    { label: 'L sofa (short)', type: 'sofa', rect: r(0.55, 1.45, 1.45, 3.3) },
    { label: 'Coffee table', type: 'coffeeTable', rect: r(1.9, 1.9, 3.1, 2.6) },
    { label: 'TV unit', type: 'tvUnit', rect: r(0.35, 4.25, 3.5, 4.7) },
    { label: 'Dining table', type: 'diningTable', rect: r(4.6, 2.0, 6.4, 3.0) },
    { label: 'Kitchen counter', type: 'counter', rect: r(8.0, 0.25, 11.75, 0.85) },
    { label: 'Kitchen counter (east)', type: 'counter', rect: r(11.15, 0.85, 11.75, 3.9) },
    { label: 'Sink', type: 'counter', circle: { center: { x: 10.9, y: 0.55 }, radius: 0.18 } },
    { label: 'Kitchen island', type: 'island', rect: r(8.4, 2.0, 10.2, 2.9) },
    { label: 'Double bed', type: 'bed', rect: r(1.35, 6.75, 3.15, 8.75) },
    { label: 'Wardrobe (bedroom 1)', type: 'wardrobe', rect: r(0.25, 4.85, 2.6, 5.45) },
    { label: 'Single bed', type: 'bed', rect: r(10.75, 6.6, 11.7, 8.6) },
    { label: 'Desk', type: 'desk', rect: r(8.1, 8.15, 9.6, 8.75) },
    { label: 'Wardrobe (bedroom 2)', type: 'wardrobe', rect: r(8.1, 7.0, 8.7, 8.1) },
    { label: 'Bathtub', type: 'bathtub', rect: r(5.7, 7.95, 8.0, 8.75) },
    { label: 'WC', type: 'wc', ellipse: { center: { x: 7.55, y: 6.55 } } },
    { label: 'Vanity', type: 'vanity', rect: r(5.75, 6.4, 6.2, 7.2) },
    { label: 'Shoe cabinet', type: 'shoeCabinet', rect: r(5.2, 6.2, 5.6, 7.3) },
  ] as FactFurniture[],
};

export type Facts = typeof FACTS;
