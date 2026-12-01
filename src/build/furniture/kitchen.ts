/**
 * Kitchen: counter runs (base cabinets, worktop with sink cut-out, tap, cooktop, oven,
 * backsplash, wall cabinets, hood), island, bar stools, fridge with an openable door.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import type { Placement } from '../../plan/furniture';
import { bookStack, type Kit } from './parts';

const F = () => CONFIG.furniture;

/** Worktop slab with round cut-outs, top at `top`, covering x0..x1 × z0..z1 (local). */
function worktop(k: Kit, x0: number, x1: number, z0: number, z1: number, top: number, t: number, holes: { x: number; z: number; r: number }[]): void {
  // Shape in (x, −z); extruded upwards by rotating −90° about X.
  const s = new THREE.Shape();
  s.moveTo(x0, -z0);
  s.lineTo(x1, -z0);
  s.lineTo(x1, -z1);
  s.lineTo(x0, -z1);
  s.lineTo(x0, -z0);
  for (const h of holes) {
    const p = new THREE.Path();
    p.absarc(h.x, -h.z, h.r, 0, Math.PI * 2, true);
    s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1, curveSegments: 32 });
  k.add(g, 'worktop', 0, top - t, 0, { rx: -Math.PI / 2 });
}

/** Base-cabinet fronts: a drawer over a door per column; an oven under the cooktop. */
function fronts(k: Kit, x0: number, x1: number, y0: number, y1: number, zf: number, ovenX: number | null): void {
  const C = F().counter;
  const n = Math.max(1, Math.round((x1 - x0) / C.doorWidth));
  const cw = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * cw + 0.002;
    const b = x0 + (i + 1) * cw - 0.002;
    const mid = (a + b) / 2;
    const drawerBottom = y1 - 0.17;
    k.box('greyLacquer', a, b, drawerBottom + 0.002, y1, zf, zf + 0.02, 0.003);
    k.box('blackMetal', mid - 0.09, mid + 0.09, y1 - 0.05, y1 - 0.038, zf + 0.02, zf + 0.04, 0.004);
    const isOven = ovenX !== null && ovenX >= a && ovenX <= b;
    if (isOven) {
      k.box('applianceBlack', a, b, y0 + 0.002, drawerBottom - 0.002, zf, zf + 0.022, 0.004);
      k.rod('stainless', 0.008, b - a - 0.12, mid, drawerBottom - 0.05, zf + 0.045, { rz: Math.PI / 2 });
    } else {
      k.box('greyLacquer', a, b, y0 + 0.002, drawerBottom - 0.002, zf, zf + 0.02, 0.003);
      k.box('blackMetal', mid - 0.09, mid + 0.09, drawerBottom - 0.06, drawerBottom - 0.048, zf + 0.02, zf + 0.04, 0.004);
    }
  }
}

export function counter(p: Placement, k: Kit): void {
  const C = F().counter;
  const W = F().wallCabinet;
  const { w, d } = p.frame;
  const H = C.height;
  const wt = C.worktop;
  const zf = d / 2 - 0.04;
  const zWall = -d / 2 - (Number.isFinite(p.backGap) ? p.backGap : 0);
  const fixtures = p.params.fixtures ?? [];
  const hobs = fixtures.filter((f) => f.kind === 'hob');
  const hobX = hobs.length ? hobs.reduce((s, h) => s + h.x, 0) / hobs.length : null;
  const hobZ = hobs.length ? hobs.reduce((s, h) => s + h.z, 0) / hobs.length : 0;

  k.box('applianceBlack', -w / 2, w / 2, 0, C.plinth, -d / 2, zf - 0.05, 0.003);
  k.box('whiteLacquer', -w / 2, w / 2, C.plinth, H - wt, -d / 2, zf, 0.004);
  fronts(k, -w / 2, w / 2, C.plinth, H - wt - 0.004, zf, hobX);
  const sinks = fixtures.filter((f) => f.kind === 'sink');
  worktop(k, -w / 2, w / 2, -d / 2, d / 2 + C.overhang, H, wt, sinks);

  for (const s of sinks) {
    k.lathe(
      'sinkSteel',
      [
        [0, -0.19],
        [s.r - 0.04, -0.19],
        [s.r - 0.012, -0.175],
        [s.r - 0.002, -0.02],
        [s.r, 0],
      ],
      s.x,
      H,
      s.z,
      40,
    );
    k.lathe(
      'sinkSteel',
      [
        [s.r - 0.001, 0.002],
        [s.r + 0.018, 0.002],
      ],
      s.x,
      H,
      s.z,
      40,
      { shadow: false },
    );
    k.cyl('applianceBlack', 0.03, 0.03, 0.004, s.x, H - 0.19, s.z, 16, { shadow: false });
    // Gooseneck tap behind the bowl.
    const tz = s.z - s.r - 0.06;
    k.cyl('chrome', 0.024, 0.028, 0.05, s.x, H, tz, 20);
    k.tube(
      'chrome',
      [
        [s.x, H + 0.04, tz],
        [s.x, H + 0.27, tz],
        [s.x, H + 0.34, tz + 0.06],
        [s.x, H + 0.29, tz + 0.15],
      ],
      0.012,
    );
    k.rod('chrome', 0.008, 0.11, s.x + 0.04, H + 0.1, tz, { rz: Math.PI / 2.4 });
  }
  if (hobs.length && hobX !== null) {
    const xs = hobs.map((h) => h.x);
    const pw = Math.max(0.6, Math.max(...xs) - Math.min(...xs) + 0.36);
    k.box('cooktopGlass', hobX - pw / 2, hobX + pw / 2, H, H + 0.006, hobZ - 0.26, hobZ + 0.26, 0.002);
    for (const h of hobs) k.torus('hobRing', h.r, 0.004, h.x, H + 0.007, h.z, { rx: Math.PI / 2, shadow: false });
    for (const h of hobs) k.cyl('blackMetal', 0.016, 0.016, 0.014, h.x, H + 0.004, hobZ + 0.21, 16, { shadow: false });
  }
  // Backsplash, wall cabinets and hood on the wall behind the run.
  for (const [a, b] of p.params.backsplash ?? []) k.box('backsplash', a, b, H, W.bottom, zWall, zWall + 0.008, 0.001);
  for (const [a, b] of p.params.wallCabinets ?? []) {
    k.box('whiteLacquer', a, b, W.bottom, W.top, zWall, zWall + W.depth - 0.02, 0.004);
    const n = Math.max(1, Math.round((b - a) / 0.5));
    const cw = (b - a) / n;
    for (let i = 0; i < n; i++) {
      const fa = a + i * cw + 0.002;
      const fb = a + (i + 1) * cw - 0.002;
      k.box('greyLacquer', fa, fb, W.bottom + 0.003, W.top - 0.003, zWall + W.depth - 0.02, zWall + W.depth, 0.003);
      const hx = i % 2 === 0 ? fb - 0.04 : fa + 0.04;
      k.box('blackMetal', hx - 0.006, hx + 0.006, W.bottom + 0.03, W.bottom + 0.17, zWall + W.depth, zWall + W.depth + 0.018, 0.003);
    }
  }
  const hood = p.params.hood;
  if (hood) {
    const [a, b] = hood;
    k.box('stainless', a, b, 1.62, 1.7, zWall, zWall + 0.5, 0.01);
    k.box('stainless', (a + b) / 2 - 0.14, (a + b) / 2 + 0.14, 1.7, CONFIG.heights.ceiling, zWall, zWall + 0.24, 0.004);
  }
  // A few things on the worktop.
  if (sinks.length) {
    const s = sinks[0];
    const bx = s.x + (s.x > 0 ? -0.42 : 0.42);
    k.box('oakWood', bx - 0.18, bx + 0.18, H, H + 0.02, -0.12, 0.12, 0.006);
    k.lathe(
      'ceramic',
      [
        [0, 0],
        [0.04, 0],
        [0.045, 0.1],
        [0, 0.1],
      ],
      bx + 0.26,
      H,
      -0.12,
      16,
    );
  }
}

export function island(p: Placement, k: Kit): void {
  const I = F().island;
  const { w, d } = p.frame;
  const H = I.height;
  const oh = p.params.overhang ?? I.overhang;
  const zBack = -d / 2;
  const zSeat = d / 2 - oh;
  k.box('applianceBlack', -w / 2 + 0.06, w / 2 - 0.06, 0, 0.1, zBack + 0.07, zSeat - 0.02, 0.003);
  k.box('whiteLacquer', -w / 2 + 0.03, w / 2 - 0.03, 0.1, H - 0.04, zBack + 0.02, zSeat, 0.004);
  // Waterfall ends.
  k.box('worktop', -w / 2, -w / 2 + 0.03, 0, H - 0.04, zBack, d / 2, 0.003);
  k.box('worktop', w / 2 - 0.03, w / 2, 0, H - 0.04, zBack, d / 2, 0.003);
  worktop(k, -w / 2, w / 2, zBack, d / 2, H, 0.04, []);
  // Fronts face the kitchen (−Z): built mirrored by rotating the drawer pattern.
  const n = Math.max(1, Math.round((w - 0.06) / F().counter.doorWidth));
  const cw = (w - 0.06) / n;
  for (let i = 0; i < n; i++) {
    const a = -w / 2 + 0.03 + i * cw + 0.002;
    const b = a + cw - 0.004;
    k.box('greyLacquer', a, b, 0.102, H - 0.045, zBack, zBack + 0.02, 0.003);
    k.box('blackMetal', (a + b) / 2 - 0.09, (a + b) / 2 + 0.09, H - 0.1, H - 0.088, zBack - 0.02, zBack, 0.004);
  }
  // Fruit bowl and a cookbook.
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.12, 0],
      [0.15, 0.07],
      [0.14, 0.075],
      [0.11, 0.015],
      [0, 0.015],
    ],
    -w / 4,
    H,
    0,
    32,
  );
  k.sphere('fruitOrange', 0.04, -w / 4 - 0.04, H + 0.05, 0.02);
  k.sphere('fruitOrange', 0.04, -w / 4 + 0.05, H + 0.05, -0.02);
  k.sphere('fruitGreen', 0.037, -w / 4, H + 0.06, 0.06);
  bookStack(k, w / 4, H, -0.1, 1, p.frame.center.y + 5);
}

export function barStool(_p: Placement, k: Kit): void {
  const seat = F().barStool.seat;
  k.cyl('chrome', 0.19, 0.2, 0.015, 0, 0, 0, 32);
  k.cyl('chrome', 0.024, 0.024, seat - 0.06, 0, 0.015, 0, 14);
  k.torus('chrome', 0.15, 0.008, 0, 0.3, 0, { rx: Math.PI / 2 });
  k.cyl('walnut', 0.18, 0.17, 0.045, 0, seat - 0.05, 0, 32);
  k.cyl('upholstery', 0.17, 0.175, 0.03, 0, seat - 0.005, 0, 32);
}

/** Fridge with an openable door (hinged on the side away from the counter) and a freezer drawer. */
export function fridge(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const h = p.height;
  const hinge = (p.params.hinge ?? 1) as 1 | -1;
  const front = d / 2 - 0.06;
  const t = 0.035;
  const split = 0.62;
  // Carcass: sides, top, back, the freezer block, open at the front above the freezer.
  k.box('fridge', -w / 2, -w / 2 + t, 0.02, h, -d / 2, front, 0.006);
  k.box('fridge', w / 2 - t, w / 2, 0.02, h, -d / 2, front, 0.006);
  k.box('fridge', -w / 2, w / 2, h - t, h, -d / 2, front, 0.006);
  k.box('fridge', -w / 2 + t, w / 2 - t, 0.02, h - t, -d / 2, -d / 2 + t, 0.003);
  k.box('fridge', -w / 2 + t, w / 2 - t, 0.02, split, -d / 2 + t, front, 0.003);
  k.box('applianceBlack', -w / 2 + 0.03, w / 2 - 0.03, 0, 0.02, -d / 2 + 0.03, front, 0.003);
  // Inside: white liner, shelves and some food.
  k.box('ceramic', -w / 2 + t, w / 2 - t, split, h - t, -d / 2 + t, -d / 2 + t + 0.01, 0.002, { shadow: false });
  for (const y of [0.95, 1.3, 1.62]) k.box('ceramic', -w / 2 + t, w / 2 - t, y, y + 0.008, -d / 2 + t, front - 0.02, 0.002, { shadow: false });
  k.cyl('fruitGreen', 0.035, 0.035, 0.26, -w / 4, 0.958, -0.05, 12);
  k.cyl('bookCream', 0.06, 0.06, 0.1, 0, 0.958, -0.08, 16);
  k.box('fruitOrange', w / 6 - 0.06, w / 6 + 0.06, 1.308, 1.4, -0.15, -0.03, 0.01);
  k.box('bookRed', -0.15, -0.02, 1.628, 1.68, -0.12, 0.02, 0.01);
  // Freezer drawer front.
  k.box('fridge', -w / 2 + 0.003, w / 2 - 0.003, 0.03, split - 0.005, front, d / 2, 0.01);
  k.rod('stainless', 0.009, w - 0.16, 0, split - 0.08, d / 2 + 0.03, { rz: Math.PI / 2 });
  // Main door: pivot at its outer front edge, swings out towards the hinge side.
  const hx = hinge * (w / 2);
  k.openable('Fridge door', new THREE.Vector3(hx, 0, d / 2), hinge * THREE.MathUtils.degToRad(105), (dk) => {
    const x0 = -hinge * (w - 0.006);
    const xa = Math.min(0, x0);
    const xb = Math.max(0, x0);
    dk.box('fridge', xa, xb, split + 0.005, h - 0.005, -0.06, 0, 0.012);
    dk.box('ceramic', xa + 0.03, xb - 0.03, split + 0.05, h - 0.05, -0.075, -0.06, 0.004, { shadow: false });
    for (const y of [0.9, 1.25, 1.6]) dk.box('ceramic', xa + 0.04, xb - 0.04, y, y + 0.08, -0.14, -0.075, 0.003, { shadow: false });
    const handleX = -hinge * (w - 0.06);
    dk.rod('stainless', 0.009, 0.5, handleX, split + 0.45, 0.03, {});
  });
}
