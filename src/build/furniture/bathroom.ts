/**
 * Bathroom and hall: bathtub with glass screen and shower, WC, vanity with vessel basin and
 * mirror, towel rail; shoe cabinet with a round mirror, coat rack with coats.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import type { Placement } from '../../plan/furniture';
import type { Kit } from './parts';

const F = () => CONFIG.furniture;

function roundedRect(x0: number, z0: number, x1: number, z1: number, r: number): THREE.Path {
  // In shape space (x, −z).
  const p = new THREE.Path();
  const [a, b, c, e] = [x0, -z1, x1, -z0];
  p.moveTo(a + r, b);
  p.lineTo(c - r, b);
  p.quadraticCurveTo(c, b, c, b + r);
  p.lineTo(c, e - r);
  p.quadraticCurveTo(c, e, c - r, e);
  p.lineTo(a + r, e);
  p.quadraticCurveTo(a, e, a, e - r);
  p.lineTo(a, b + r);
  p.quadraticCurveTo(a, b, a + r, b);
  return p;
}

export function bathtub(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const h = F().bathtub.height;
  const inset = 0.075;
  const outer = new THREE.Shape(roundedRect(-w / 2, -d / 2, w / 2, d / 2, 0.03).getPoints(6));
  outer.holes.push(
    new THREE.Path(
      roundedRect(-w / 2 + inset, -d / 2 + inset, w / 2 - inset, d / 2 - inset, 0.2)
        .getPoints(10)
        .reverse(),
    ),
  );
  const shell = new THREE.ExtrudeGeometry(outer, { depth: h, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2, curveSegments: 10 });
  k.add(shell, 'ceramic', 0, 0, 0, { rx: -Math.PI / 2 });
  k.box('ceramic', -w / 2 + inset, w / 2 - inset, 0.1, 0.13, -d / 2 + inset, d / 2 - inset, 0.06);
  // Mixer + spout on the wall side, shower at the +X end behind a glass screen.
  k.box('chrome', -0.1, 0.1, h + 0.12, h + 0.16, -d / 2 + 0.005, -d / 2 + 0.06, 0.015);
  k.box('chrome', -0.025, 0.025, h + 0.09, h + 0.12, -d / 2 + 0.04, -d / 2 + 0.2, 0.01);
  const sx = w / 2 - 0.32;
  k.rod('chrome', 0.011, 1.1, sx, h + 0.75, -d / 2 + 0.035, {});
  k.box('chrome', sx - 0.05, sx + 0.05, h + 0.28, h + 0.34, -d / 2 + 0.01, -d / 2 + 0.06, 0.01);
  k.rod('chrome', 0.009, 0.28, sx, h + 1.3, -d / 2 + 0.17, { rx: Math.PI / 2 });
  k.cyl('chrome', 0.1, 0.1, 0.015, sx, h + 1.28, -d / 2 + 0.3, 32);
  k.box('glass', w / 2 - 0.85, w / 2 - 0.02, h + 0.01, h + 1.45, d / 2 - 0.06, d / 2 - 0.05, 0.002);
  k.box('chrome', w / 2 - 0.03, w / 2 - 0.005, h + 0.01, h + 1.45, d / 2 - 0.07, d / 2 - 0.04, 0.003);
  // Folded towels on the rim at the other end.
  k.box('towel', -w / 2 + 0.02, -w / 2 + 0.3, h + 0.01, h + 0.07, -0.18, 0.18, 0.02);
  k.box('towelBlue', -w / 2 + 0.03, -w / 2 + 0.29, h + 0.07, h + 0.12, -0.16, 0.16, 0.02);
}

/** WC facing +Z: cistern at the back, elliptical bowl, seat and lid. */
export function wc(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const W = F().wc;
  const tankD = 0.2;
  const z0 = -d / 2;
  k.box('ceramic', -w / 2 - 0.01, w / 2 + 0.01, 0.36, W.tank, z0, z0 + tankD, 0.03);
  k.cyl('chrome', 0.028, 0.028, 0.01, 0, W.tank, z0 + tankD / 2, 20);
  const bz = (z0 + tankD + d / 2) / 2;
  const a = w / 2;
  const b = (d / 2 - (z0 + tankD)) / 2;
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.55, 0],
      [0.62, 0.18],
      [0.86, 0.3],
      [1, W.seat - 0.03],
      [0.9, W.seat - 0.02],
      [0, W.seat - 0.06],
    ],
    0,
    0,
    bz,
    32,
    { sx: a, sz: b },
  );
  k.box('ceramic', -0.08, 0.08, 0.1, 0.38, z0 + tankD - 0.04, bz, 0.03);
  k.torus('whiteLacquer', 0.84, 0.1, 0, W.seat - 0.005, bz, { rx: Math.PI / 2, sx: a, sy: b });
  k.cyl('whiteLacquer', 1, 1, 0.018, 0, W.seat + 0.012, bz, 32, { sx: a * 0.98, sz: b * 0.98 });
}

export function vanity(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const V = F().vanity;
  const zWall = -d / 2 - (Number.isFinite(p.backGap) ? p.backGap : 0);
  k.box('walnut', -w / 2, w / 2, 0.38, V.height - 0.03, -d / 2, d / 2 - 0.02, 0.006);
  for (const [y0, y1] of [
    [0.39, 0.6],
    [0.61, V.height - 0.035],
  ]) {
    k.box('oakWood', -w / 2 + 0.01, w / 2 - 0.01, y0, y1, d / 2 - 0.02, d / 2, 0.004);
    k.box('brass', -0.08, 0.08, y1 - 0.04, y1 - 0.03, d / 2, d / 2 + 0.015, 0.003);
  }
  k.box('worktop', -w / 2 - 0.01, w / 2 + 0.01, V.height - 0.03, V.height, -d / 2, d / 2 + 0.01, 0.004);
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.13, 0],
      [0.19, 0.06],
      [0.2, 0.14],
      [0.19, 0.145],
      [0.17, 0.06],
      [0.04, 0.02],
      [0, 0.02],
    ],
    0,
    V.height,
    0.02,
    36,
  );
  k.cyl('chrome', 0.016, 0.02, 0.3, 0, V.height, -d / 2 + 0.06, 16);
  k.rod('chrome', 0.01, 0.16, 0, V.height + 0.3, -d / 2 + 0.13, { rx: Math.PI / 2 });
  k.cyl('ceramic', 0.03, 0.03, 0.12, w / 2 - 0.08, V.height, -d / 2 + 0.08, 16);
  k.cyl('chrome', 0.012, 0.012, 0.04, w / 2 - 0.08, V.height + 0.12, -d / 2 + 0.08, 10);
  // Mirror with a thin dark frame.
  const mw = Math.max(0.4, w - 0.06);
  k.box('artFrame', -mw / 2 - 0.012, mw / 2 + 0.012, V.mirrorBottom - 0.012, V.mirrorTop + 0.012, zWall + 0.004, zWall + 0.022, 0.004);
  k.box('mirror', -mw / 2, mw / 2, V.mirrorBottom, V.mirrorTop, zWall + 0.022, zWall + 0.026, 0.001, { shadow: false });
}

export function towelRail(p: Placement, k: Kit): void {
  const { w } = p.frame;
  const y = p.elevation + p.height - 0.08;
  k.rod('chrome', 0.011, w, 0, y, 0, { rz: Math.PI / 2 });
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) k.rod('chrome', 0.009, 0.07, x, y, -0.035, { rx: Math.PI / 2 });
  k.box('towel', -w / 2 + 0.07, w / 2 - 0.07, p.elevation + 0.02, y, 0.012, 0.026, 0.006);
  k.box('towel', -w / 2 + 0.07, w / 2 - 0.07, p.elevation + 0.12, y, -0.026, -0.012, 0.006);
  k.rod('towel', 0.019, w - 0.14, 0, y + 0.004, 0, { rz: Math.PI / 2 });
}

export function shoeCabinet(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const h = F().shoeCabinet.height;
  const zWall = -d / 2 - (Number.isFinite(p.backGap) ? p.backGap : 0);
  for (const x of [-w / 2 + 0.04, w / 2 - 0.04]) for (const z of [-d / 2 + 0.04, d / 2 - 0.04]) k.cyl('blackMetal', 0.012, 0.01, 0.1, x, 0, z, 8);
  k.box('oakWood', -w / 2, w / 2, 0.1, h, -d / 2, d / 2 - 0.018, 0.008);
  for (const [a, b] of [
    [-w / 2 + 0.01, -0.003],
    [0.003, w / 2 - 0.01],
  ]) {
    k.box('whiteLacquer', a, b, 0.12, h - 0.03, d / 2 - 0.018, d / 2, 0.004);
    k.box('brass', (a + b) / 2 - 0.05, (a + b) / 2 + 0.05, h - 0.07, h - 0.06, d / 2, d / 2 + 0.014, 0.003);
  }
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.09, 0],
      [0.11, 0.04],
      [0.1, 0.045],
      [0.08, 0.01],
      [0, 0.01],
    ],
    -w / 4,
    h,
    0,
    24,
  );
  pottedPlantOnTop(k, w / 4, h, -0.02);
  // Round mirror on the wall above.
  k.cyl('mirror', 0.34, 0.34, 0.008, 0, 1.6, zWall + 0.02, 48, { rx: Math.PI / 2, shadow: false });
  k.torus('brass', 0.345, 0.012, 0, 1.6, zWall + 0.02, {});
}

function pottedPlantOnTop(k: Kit, x: number, y0: number, z: number): void {
  k.lathe(
    'potWhite',
    [
      [0, 0],
      [0.05, 0],
      [0.065, 0.1],
      [0, 0.095],
    ],
    x,
    y0,
    z,
    20,
  );
  for (let i = 0; i < 6; i++) k.sphere(i % 2 ? 'leaf' : 'leafLight', 0.05, x + Math.cos(i) * 0.04, y0 + 0.14 + (i % 3) * 0.03, z + Math.sin(i) * 0.04, { sy: 0.7 });
}

export function coatRack(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const y = p.elevation + 0.72;
  const zb = -d / 2;
  k.box('oakWood', -w / 2, w / 2, y - 0.06, y + 0.06, zb, zb + 0.022, 0.006);
  const hooks = Math.max(3, Math.round(w / 0.22));
  for (let i = 0; i < hooks; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / hooks;
    k.rod('brass', 0.007, 0.07, x, y, zb + 0.05, { rx: Math.PI / 2 - 0.35 });
    k.sphere('brass', 0.011, x, y + 0.012, zb + 0.085);
  }
  // Two coats and a scarf.
  const coats: [number, 'coat' | 'coatCamel'][] = [
    [-w / 2 + (0.5 * w) / hooks, 'coat'],
    [-w / 2 + (2.5 * w) / hooks, 'coatCamel'],
  ];
  for (const [x, m] of coats) {
    k.boxC(m, 0.4, 0.95, 0.12, x, y - 0.5, zb + 0.1, 0.05, { rx: 0.03 });
    k.boxC(m, 0.3, 0.12, 0.13, x, y - 0.04, zb + 0.1, 0.05);
  }
  k.boxC('accentMustard', 0.09, 0.7, 0.03, -w / 2 + (1.5 * w) / hooks, y - 0.33, zb + 0.085, 0.012);
}
