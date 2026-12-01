/**
 * Bedrooms: bed (headboard on the wall side), nightstands with lamps, wardrobes with
 * openable doors, desk with laptop and lamp, office chair.
 */
import * as THREE from 'three';
import { CONFIG, type MaterialKey } from '../../config';
import type { Placement } from '../../plan/furniture';
import { bookStack, type Kit, rng, tableLamp } from './parts';

const F = () => CONFIG.furniture;

export function bed(p: Placement, k: Kit): void {
  const B = F().bed;
  const { w, d } = p.frame;
  const double = p.params.double ?? w >= 1.3;
  const hb = p.params.headboardMax ?? B.headboard;
  const frameTop = B.frame;
  const mTop = frameTop + B.mattress;
  const z0 = -d / 2;
  for (const x of [-w / 2 + 0.07, w / 2 - 0.07]) for (const z of [z0 + 0.12, d / 2 - 0.07]) k.cyl('oakWood', 0.022, 0.018, 0.06, x, 0, z, 12);
  k.box('upholstery', -w / 2, w / 2, 0.06, frameTop, z0 + 0.08, d / 2, 0.03);
  // Channel-tufted headboard.
  const n = Math.max(3, Math.round((w + 0.08) / 0.27));
  const cw = (w + 0.08) / n;
  for (let i = 0; i < n; i++) k.box('upholstery', -w / 2 - 0.04 + i * cw + 0.003, -w / 2 - 0.04 + (i + 1) * cw - 0.003, 0.06, hb, z0, z0 + 0.08, 0.035);
  k.box('mattress', -w / 2 + 0.02, w / 2 - 0.02, frameTop, mTop, z0 + 0.1, d / 2 - 0.02, 0.06);
  const pz = Math.max(0.3, p.params.pillowZone ?? 0.4);
  const zs = z0 + 0.1 + pz + 0.03;
  const duvet: MaterialKey = double ? 'duvet' : 'duvetBlue';
  k.box(duvet, -w / 2 - 0.025, w / 2 + 0.025, mTop - 0.15, mTop + 0.05, zs, d / 2 + 0.025, 0.05);
  k.box('linen', -w / 2 - 0.03, w / 2 + 0.03, mTop - 0.02, mTop + 0.075, zs, zs + 0.22, 0.04);
  k.box('throwBrown', -w / 2 - 0.035, w / 2 + 0.035, mTop + 0.05, mTop + 0.072, d / 2 - 0.55, d / 2 - 0.15, 0.01);
  // Pillows leaning on the headboard + accent cushions.
  const count = double ? 2 : 1;
  const pw = Math.min(0.7, (w - 0.12) / count - 0.04);
  for (let i = 0; i < count; i++) {
    const x = count === 1 ? 0 : (i - 0.5) * (pw + 0.05);
    k.boxC('linen', pw, 0.14, 0.42, x, mTop + 0.12, z0 + 0.1 + 0.2, 0.065, { rx: -0.45 });
  }
  const accents: MaterialKey[] = double ? ['accentTeal', 'accentMustard'] : ['accentTerracotta'];
  accents.forEach((m, i) => {
    const x = accents.length === 1 ? 0 : (i - 0.5) * 0.42;
    k.boxC(m, 0.38, 0.36, 0.11, x, mTop + 0.17, z0 + 0.1 + pz - 0.02, 0.05, { rx: -0.35 });
  });
}

export function nightstand(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const h = F().nightstand.height;
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) for (const z of [-d / 2 + 0.03, d / 2 - 0.03]) k.box('walnut', x - 0.012, x + 0.012, 0, 0.14, z - 0.012, z + 0.012, 0.003);
  k.box('walnut', -w / 2, w / 2, 0.14, h, -d / 2, d / 2 - 0.01, 0.008);
  k.box('oakWood', -w / 2 + 0.02, w / 2 - 0.02, h - 0.17, h - 0.03, d / 2 - 0.012, d / 2, 0.004);
  k.sphere('brass', 0.012, 0, h - 0.1, d / 2 + 0.008);
  if (p.params.lamp) tableLamp(k, -0.04, h, -0.05);
  bookStack(k, 0.08, h, 0.1, 2, p.frame.center.x + p.frame.center.y);
}

const GARMENTS: MaterialKey[] = ['coat', 'accentTeal', 'linen', 'coatCamel', 'bookBlue', 'accentTerracotta', 'rugDark', 'duvetBlue'];

/** Wardrobe with hinged doors (each can be opened with E), hanging rail and clothes. */
export function wardrobe(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const h = p.height;
  const t = 0.018;
  const zf = d / 2 - 0.02;
  k.box('applianceBlack', -w / 2 + 0.03, w / 2 - 0.03, 0, 0.08, -d / 2 + 0.03, zf - 0.03, 0.002);
  k.box('whiteLacquer', -w / 2, -w / 2 + t, 0, h, -d / 2, zf, 0.003);
  k.box('whiteLacquer', w / 2 - t, w / 2, 0, h, -d / 2, zf, 0.003);
  k.box('whiteLacquer', -w / 2, w / 2, h - t, h, -d / 2, zf, 0.003);
  k.box('whiteLacquer', -w / 2 + t, w / 2 - t, 0.08, 0.08 + t, -d / 2, zf, 0.002);
  k.box('interior', -w / 2 + t, w / 2 - t, 0.08, h - t, -d / 2, -d / 2 + 0.012, 0.002, { shadow: false });
  k.box('interior', -w / 2 + t, w / 2 - t, h - 0.34, h - 0.34 + t, -d / 2, zf - 0.01, 0.002);
  const rodY = h - 0.42;
  k.rod('chrome', 0.012, w - 2 * t, 0, rodY, 0, { rz: Math.PI / 2 });
  const r = rng(p.frame.center.x * 3 + p.frame.center.y);
  for (let x = -w / 2 + 0.12; x < w / 2 - 0.1; x += 0.07 + r() * 0.06) {
    const len = 0.7 + r() * 0.35;
    k.boxC(GARMENTS[Math.floor(r() * GARMENTS.length)], 0.03, len, Math.min(0.44, d - 0.12), x, rodY - 0.03 - len / 2, 0, 0.012, { rz: (r() - 0.5) * 0.05 });
  }
  // Doors: pairs hinged on their outer edges, swing 100°.
  const n = Math.max(2, Math.round(w / F().wardrobe.doorWidth));
  const dw = w / n;
  for (let i = 0; i < n; i++) {
    const hingeLeft = i % 2 === 0;
    const xh = hingeLeft ? -w / 2 + i * dw : -w / 2 + (i + 1) * dw;
    const sign = hingeLeft ? 1 : -1;
    k.openable('Wardrobe door', new THREE.Vector3(xh, 0, d / 2), (hingeLeft ? -1 : 1) * THREE.MathUtils.degToRad(100), (dk) => {
      const a = sign > 0 ? 0.002 : -dw + 0.002;
      const b = sign > 0 ? dw - 0.002 : -0.002;
      dk.box('whiteLacquer', a, b, 0.085, h - 0.004, -0.02, 0, 0.004);
      const hx = sign > 0 ? dw - 0.045 : -dw + 0.045;
      dk.box('blackMetal', hx - 0.008, hx + 0.008, 0.95, 1.35, 0, 0.022, 0.004);
    });
  }
}

export function desk(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const h = F().desk.height;
  k.box('oakWood', -w / 2, w / 2, h - 0.03, h, -d / 2, d / 2, 0.006);
  for (const x of [-w / 2 + 0.04, w / 2 - 0.04]) {
    for (const z of [-d / 2 + 0.04, d / 2 - 0.04]) k.box('blackMetal', x - 0.015, x + 0.015, 0, h - 0.03, z - 0.015, z + 0.015, 0.003);
    k.box('blackMetal', x - 0.015, x + 0.015, 0.05, 0.08, -d / 2 + 0.04, d / 2 - 0.04, 0.003);
  }
  k.box('blackMetal', -w / 2 + 0.04, w / 2 - 0.04, h - 0.1, h - 0.07, -d / 2 + 0.03, -d / 2 + 0.05, 0.003);
  k.box('whiteLacquer', w / 2 - 0.45, w / 2 - 0.06, h - 0.17, h - 0.03, -d / 2 + 0.06, d / 2 - 0.03, 0.004);
  k.box('brass', w / 2 - 0.3, w / 2 - 0.2, h - 0.11, h - 0.1, d / 2 - 0.03, d / 2 - 0.015, 0.003);
  // Laptop, lamp, books, mug.
  const lx = -0.1;
  k.box('greyLacquer', lx - 0.165, lx + 0.165, h, h + 0.016, -0.04, 0.19, 0.005);
  k.boxC('greyLacquer', 0.33, 0.22, 0.007, lx, h + 0.016 + 0.105, -0.04 - 0.035, 0.004, { rx: -0.32 });
  k.boxC('tvScreen', 0.3, 0.19, 0.001, lx, h + 0.016 + 0.105, -0.036 - 0.035, 0, { rx: -0.32 });
  k.cyl('blackMetal', 0.07, 0.075, 0.02, -w / 2 + 0.18, h, -0.12, 20);
  k.tube(
    'blackMetal',
    [
      [-w / 2 + 0.18, h + 0.02, -0.12],
      [-w / 2 + 0.2, h + 0.32, -0.16],
      [-w / 2 + 0.33, h + 0.42, -0.06],
    ],
    0.008,
  );
  k.lathe(
    'blackMetal',
    [
      [0.02, 0.06],
      [0.06, 0.02],
      [0.075, 0],
    ],
    -w / 2 + 0.36,
    h + 0.33,
    -0.04,
    20,
    { rx: 0.35 },
  );
  bookStack(k, w / 2 - 0.25, h, -0.12, 3, p.frame.center.x);
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.04, 0],
      [0.042, 0.095],
      [0.038, 0.095],
      [0.036, 0.008],
      [0, 0.008],
    ],
    0.25,
    h,
    0.12,
    20,
  );
}

/** Office chair facing the desk (+Z). */
export function deskChair(_p: Placement, k: Kit): void {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    k.box('applianceBlack', -0.012, 0.012, 0.05, 0.075, 0, 0.3, 0.006, { ry: a });
    k.sphere('applianceBlack', 0.025, Math.sin(a) * 0.29, 0.025, Math.cos(a) * 0.29);
  }
  k.cyl('chrome', 0.022, 0.022, 0.34, 0, 0.07, 0, 14);
  k.box('applianceBlack', -0.23, 0.23, 0.4, 0.43, -0.22, 0.22, 0.01);
  k.box('accentTeal', -0.235, 0.235, 0.43, 0.5, -0.23, 0.23, 0.035);
  k.box('applianceBlack', -0.02, 0.02, 0.45, 0.7, -0.25, -0.22, 0.005);
  k.boxC('accentTeal', 0.44, 0.46, 0.06, 0, 0.88, -0.25, 0.03, { rx: -0.12 });
}
