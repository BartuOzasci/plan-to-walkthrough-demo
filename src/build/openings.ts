/**
 * Windows (anthracite aluminium frames, sashes, glass, sills) and doors (linings, casings and
 * hinged leaves). Static parts are merged per material; each door leaf is a `Door` that pivots
 * on the DXF arc centre and swings along the DXF arc range.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CONFIG, type MaterialKey } from '../config';
import { add, dot, scale, sub } from '../plan/geom';
import type { DoorOpening, PlanModel, WindowOpening } from '../plan/model';
import type { MaterialLibrary } from './materials';
import { mergeChildren, MeshBuilder, world, yawOf } from './meshkit';

// ---------------------------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------------------------

function buildWindow(w: WindowOpening, mb: MeshBuilder): void {
  const C = CONFIG.windows;
  const g = w.gap;
  const O = g.origin;
  const { u, v } = g;
  const W = g.width;
  const D = g.depth;
  const fp = w.framePlane;
  const wf: [number, number] = [fp - C.frameDepth / 2, fp + C.frameDepth / 2];
  const z0 = w.sill;
  const z1 = w.head;
  const ff = C.frameFace;
  const alu = mb.get('aluminium');

  // Outer frame.
  alu.obox(O, u, v, [0, W], wf, [z0, z0 + ff]);
  alu.obox(O, u, v, [0, W], wf, [z1 - ff, z1]);
  alu.obox(O, u, v, [0, ff], wf, [z0 + ff, z1 - ff]);
  alu.obox(O, u, v, [W - ff, W], wf, [z0 + ff, z1 - ff]);

  // Panes separated by mullions.
  const n = Math.max(1, Math.round(W / C.paneTargetWidth));
  const centres = Array.from({ length: n - 1 }, (_, k) => ((k + 1) * W) / n);
  for (const c of centres) alu.obox(O, u, v, [c - ff / 2, c + ff / 2], wf, [z0 + ff, z1 - ff]);
  const glassKey: MaterialKey = w.frosted ? 'glassFrosted' : 'glass';
  const sc = fp + w.interiorSign * 0.006;
  const ws: [number, number] = [sc - C.sashDepth / 2, sc + C.sashDepth / 2];
  const wg: [number, number] = [fp - C.glassThickness / 2, fp + C.glassThickness / 2];
  const sf = C.sashFace;
  for (let k = 0; k < n; k++) {
    const a = k === 0 ? ff : centres[k - 1] + ff / 2;
    const b = k === n - 1 ? W - ff : centres[k] - ff / 2;
    const pz0 = z0 + ff;
    const pz1 = z1 - ff;
    // Sash frame.
    alu.obox(O, u, v, [a, b], ws, [pz0, pz0 + sf]);
    alu.obox(O, u, v, [a, b], ws, [pz1 - sf, pz1]);
    alu.obox(O, u, v, [a, a + sf], ws, [pz0 + sf, pz1 - sf]);
    alu.obox(O, u, v, [b - sf, b], ws, [pz0 + sf, pz1 - sf]);
    // Glass.
    mb.get(glassKey).obox(O, u, v, [a + sf - 0.004, b - sf + 0.004], wg, [pz0 + sf - 0.004, pz1 - sf + 0.004]);
    // Handle on the interior face of the sash, on the opening stile.
    const hs = k % 2 === 0 ? b - sf / 2 : a + sf / 2;
    const face = w.interiorSign === 1 ? ws[1] : ws[0];
    const hz = Math.min(pz1 - 0.2, Math.max(pz0 + 0.25, (pz0 + pz1) / 2));
    mb.get('chrome').obox(O, u, v, [hs - 0.012, hs + 0.012], [face, face + w.interiorSign * 0.025], [hz - 0.02, hz + 0.02]);
    mb.get('chrome').obox(O, u, v, [hs - 0.01, hs + 0.01], [face + w.interiorSign * 0.018, face + w.interiorSign * 0.034], [hz - 0.13, hz + 0.01]);
  }

  // Interior sill board (stone, with "ears" into the jambs) and exterior sill.
  const t = C.sillBoardThickness;
  const inner: [number, number] = w.interiorSign === 1 ? [wf[1], D + C.sillBoardOverhang] : [-C.sillBoardOverhang, wf[0]];
  const outer: [number, number] = w.interiorSign === 1 ? [-C.outerSillOverhang, wf[0]] : [wf[1], D + C.outerSillOverhang];
  mb.get('sillStone').obox(O, u, v, [-C.sillBoardEars, W + C.sillBoardEars], inner, [z0, z0 + t]);
  mb.get('sillStone').obox(O, u, v, [-0.02, W + 0.02], outer, [z0 - 0.002, z0 + C.outerSillThickness - 0.01]);
}

// ---------------------------------------------------------------------------------------------
// Doors
// ---------------------------------------------------------------------------------------------

interface DoorDims {
  lining: number;
  hingeDepth: number;
  /** Direction along v from the hinge face into the wall. */
  inward: 1 | -1;
}

function doorDims(d: DoorOpening): DoorDims {
  const g = d.gap;
  const hingeDepth = Math.min(g.depth, Math.max(0, dot(sub(d.hinge, g.origin), g.v)));
  const inward: 1 | -1 = hingeDepth < g.depth / 2 ? 1 : -1;
  const lining = d.doorType === 'balcony' ? CONFIG.windows.frameFace : CONFIG.doors.liningThickness;
  return { lining, hingeDepth, inward };
}

function buildDoorFrame(d: DoorOpening, mb: MeshBuilder): void {
  const C = CONFIG.doors;
  const g = d.gap;
  const O = g.origin;
  const { u, v } = g;
  const W = g.width;
  const D = g.depth;
  const H = d.head;
  const { lining: L, hingeDepth, inward } = doorDims(d);
  const key: MaterialKey = d.doorType === 'entrance' ? 'steelDoor' : d.doorType === 'balcony' ? 'aluminium' : 'doorLining';
  const depthRange: [number, number] = d.doorType === 'balcony' ? [hingeDepth, hingeDepth + inward * CONFIG.windows.frameDepth] : [0, D];
  const frame = mb.get(key);
  frame.obox(O, u, v, [0, L], depthRange, [0, H]);
  frame.obox(O, u, v, [W - L, W], depthRange, [0, H]);
  frame.obox(O, u, v, [L, W - L], depthRange, [H - L, H]);
  if (d.doorType === 'balcony') {
    frame.obox(O, u, v, [L, W - L], depthRange, [0, 0.025]);
    return;
  }
  // Casings (architraves) on both wall faces.
  const cw = C.casingWidth;
  const ct = C.casingThickness;
  const casingKey: MaterialKey = d.doorType === 'entrance' ? 'steelDoor' : 'doorLining';
  for (const wr of [
    [-ct, 0],
    [D, D + ct],
  ] as [number, number][]) {
    const c = mb.get(casingKey);
    c.obox(O, u, v, [L - cw, L], wr, [0, H - L]);
    c.obox(O, u, v, [W - L, W - L + cw], wr, [0, H - L]);
    c.obox(O, u, v, [L - cw, W - L + cw], wr, [H - L, H - L + cw]);
  }
}

/** A hinged door leaf. Plan angles map 1:1 to three.js yaw about +Y. */
export class Door {
  readonly pivot = new THREE.Group();
  readonly leaf = new THREE.Group();
  readonly closedYaw: number;
  readonly sweep: number;
  private progress = 0;
  private target = 0;

  constructor(
    readonly opening: DoorOpening,
    /** Human-readable name, e.g. "BANYO door". */
    readonly label: string,
    materials: MaterialLibrary,
  ) {
    const C = CONFIG.doors;
    const g = opening.gap;
    const { lining: L } = doorDims(opening);
    const gap = C.leafGap;
    const a0 = L + gap;
    const a1 = g.width - L - gap;
    const len = a1 - a0;
    const t = C.leafThickness[opening.doorType];
    const h = opening.head - L - gap - C.floorGap;
    const sigma = Math.sign(opening.sweep) || 1;
    this.closedYaw = yawOf(opening.closedAngle);
    this.sweep = opening.sweep;

    this.pivot.name = `door-${opening.id}`;
    this.pivot.position.copy(world(opening.hinge, 0));
    this.pivot.rotation.y = this.closedYaw;
    this.pivot.add(this.leaf);

    const cx = a0 + len / 2;
    const cy = C.floorGap + h / 2;
    const cz = (sigma * t) / 2;
    const mat = (k: MaterialKey): THREE.Material => materials.get(k);
    const add = (geo: THREE.BufferGeometry, k: MaterialKey, x: number, y: number, z: number): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat(k));
      m.position.set(x, y, z);
      m.castShadow = !materials.isTransmissive(k);
      m.receiveShadow = true;
      this.leaf.add(m);
      return m;
    };

    if (opening.doorType === 'balcony') {
      const s = 0.075;
      const bottom = 0.11;
      add(new RoundedBoxGeometry(s, h, t, 2, 0.004), 'aluminium', a0 + s / 2, cy, cz);
      add(new RoundedBoxGeometry(s, h, t, 2, 0.004), 'aluminium', a1 - s / 2, cy, cz);
      add(new RoundedBoxGeometry(len - 2 * s, s, t, 2, 0.004), 'aluminium', cx, C.floorGap + h - s / 2, cz);
      add(new RoundedBoxGeometry(len - 2 * s, bottom, t, 2, 0.004), 'aluminium', cx, C.floorGap + bottom / 2, cz);
      add(new THREE.BoxGeometry(len - 2 * s + 0.01, h - s - bottom + 0.01, CONFIG.windows.glassThickness), 'glass', cx, C.floorGap + bottom + (h - s - bottom) / 2, cz);
    } else {
      add(new RoundedBoxGeometry(len, h, t, 2, 0.005), opening.doorType === 'entrance' ? 'steelDoor' : 'doorLeaf', cx, cy, cz);
      if (opening.doorType === 'entrance') {
        // Peephole.
        const eye = new THREE.CylinderGeometry(0.009, 0.009, t + 0.012, 16);
        eye.rotateX(Math.PI / 2);
        add(eye, 'chrome', cx, 1.55, cz);
      }
    }
    // Lever handles on both faces, near the free edge.
    const hx = a1 - 0.07;
    const hy = C.handleHeight;
    for (const side of [0, 1]) {
      const faceZ = side === 0 ? 0 : sigma * t;
      const out = side === 0 ? -sigma : sigma;
      const rose = new THREE.CylinderGeometry(0.026, 0.026, 0.01, 24);
      rose.rotateX(Math.PI / 2);
      add(rose, 'chrome', hx, hy, faceZ + out * 0.005);
      const neck = new THREE.CylinderGeometry(0.009, 0.009, 0.05, 12);
      neck.rotateX(Math.PI / 2);
      add(neck, 'chrome', hx, hy, faceZ + out * 0.03);
      add(new RoundedBoxGeometry(0.13, 0.02, 0.018, 2, 0.006), 'chrome', hx - 0.055, hy, faceZ + out * 0.055);
    }
    // One draw call per material per leaf.
    mergeChildren(this.leaf);
  }

  /** 0 = closed, 1 = fully open along the DXF swing. */
  get openAmount(): number {
    return this.progress;
  }
  get isOpen(): boolean {
    return this.target > 0.5;
  }
  setOpen(open: boolean, instant = false): void {
    this.target = open ? 1 : 0;
    if (instant) {
      this.progress = this.target;
      this.apply();
    }
  }
  toggle(): void {
    this.setOpen(!this.isOpen);
  }
  /**
   * Advance the swing animation. `blocked` can veto a step (e.g. the player stands in the
   * swing path); the leaf then waits and continues once the way is clear.
   * Returns true while the leaf moved this frame.
   */
  update(dt: number, blocked?: (door: Door) => boolean): boolean {
    if (this.progress === this.target) return false;
    const prev = this.progress;
    const step = dt / CONFIG.doors.swingDuration;
    this.progress = this.target > this.progress ? Math.min(this.target, this.progress + step) : Math.max(this.target, this.progress - step);
    this.apply();
    if (blocked?.(this)) {
      this.progress = prev;
      this.apply();
      return false;
    }
    return true;
  }
  /** True while the leaf is moving or waiting for the way to clear. */
  get moving(): boolean {
    return this.progress !== this.target;
  }
  private apply(): void {
    // Smoothstep easing.
    const e = this.progress * this.progress * (3 - 2 * this.progress);
    this.pivot.rotation.y = this.closedYaw + this.sweep * e;
    this.pivot.updateMatrixWorld(true);
  }
  /** World-space centre of the doorway (for proximity checks). */
  centre(): THREE.Vector3 {
    const g = this.opening.gap;
    return world(add(g.origin, add(scale(g.u, g.width / 2), scale(g.v, g.depth / 2))), 1.0);
  }
}

export interface OpeningsBuild {
  group: THREE.Group;
  /** Static parts: window frames, glass, sills, door linings and casings. */
  frames: THREE.Group;
  doors: Door[];
}

/** "Entrance door", "Balcony door" or "<room> door" (the room the leaf swings into). */
export function doorLabel(plan: PlanModel, d: DoorOpening): string {
  if (d.doorType === 'entrance') return 'Entrance door';
  if (d.doorType === 'balcony') return 'Balcony door';
  const swingSide = d.sides.find((s) => s.sign === d.swingSign) ?? d.sides[0];
  const room = swingSide.region.kind === 'room' ? plan.rooms.find((r) => swingSide.region.kind === 'room' && r.id === swingSide.region.roomId) : undefined;
  return room ? `${room.name} door` : 'Door';
}

export function buildOpenings(plan: PlanModel, materials: MaterialLibrary): OpeningsBuild {
  const mb = new MeshBuilder();
  const doors: Door[] = [];
  for (const o of plan.openings) {
    if (o.kind === 'window') buildWindow(o, mb);
    else if (o.kind === 'door') {
      buildDoorFrame(o, mb);
      doors.push(new Door(o, doorLabel(plan, o), materials));
    }
  }
  const group = new THREE.Group();
  group.name = 'openings';
  const frames = mb.build(materials, 'opening-frames');
  group.add(frames);
  for (const d of doors) group.add(d.pivot);
  return { group, frames, doors };
}
