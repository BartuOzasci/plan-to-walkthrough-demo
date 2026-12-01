/**
 * Living room pieces: sofa modules, coffee table, TV unit + wall TV, dining table and chairs,
 * rugs, floor lamp, pendants.
 */
import { CONFIG, type MaterialKey } from '../../config';
import type { Placement } from '../../plan/furniture';
import { bookStack, type Kit, rng } from './parts';

const F = () => CONFIG.furniture;

/** One sofa module; ends are 'arm', 'corner' (back continues round the end) or 'open'. */
export function sofa(p: Placement, k: Kit): void {
  const S = F().sofa;
  const { w, d } = p.frame;
  const ends = p.params.ends ?? { minX: 'arm', maxX: 'arm' };
  const x0 = -w / 2;
  const x1 = w / 2;
  const z0 = -d / 2;
  const z1 = d / 2;
  const legH = S.legs;
  const seatBase = S.seat - 0.13;
  const bd = S.backDepth;
  // Legs (none under open ends, where the next module continues).
  for (const lx of [x0 + 0.07, x1 - 0.07]) {
    const end = lx < 0 ? ends.minX : ends.maxX;
    if (end === 'open') continue;
    for (const lz of [z0 + 0.07, z1 - 0.07]) k.cyl('blackMetal', 0.018, 0.012, legH, lx, 0, lz, 10);
  }
  // Base, back, arms / corner backs.
  k.box('sofaFabric', x0, x1, legH, seatBase, z0, z1, 0.02);
  k.box('sofaFabric', x0, x1, seatBase - 0.01, S.back, z0, z0 + bd, 0.035);
  const sideStart = (e: string): number => (e === 'arm' ? S.armWidth : e === 'corner' ? bd : 0);
  if (ends.minX === 'arm') k.box('sofaFabric', x0, x0 + S.armWidth, legH, S.arm, z0, z1, 0.05);
  if (ends.maxX === 'arm') k.box('sofaFabric', x1 - S.armWidth, x1, legH, S.arm, z0, z1, 0.05);
  if (ends.minX === 'corner') k.box('sofaFabric', x0, x0 + bd, seatBase - 0.01, S.back, z0, z1, 0.035);
  if (ends.maxX === 'corner') k.box('sofaFabric', x1 - bd, x1, seatBase - 0.01, S.back, z0, z1, 0.035);
  // Seat cushions.
  const sx0 = x0 + sideStart(ends.minX) + 0.008;
  const sx1 = x1 - sideStart(ends.maxX) - 0.008;
  const n = Math.max(1, Math.round((sx1 - sx0) / 0.78));
  const cw = (sx1 - sx0) / n;
  for (let i = 0; i < n; i++) {
    k.box('sofaCushion', sx0 + i * cw + 0.004, sx0 + (i + 1) * cw - 0.004, seatBase, S.seat, z0 + bd + 0.006, z1 - 0.01, 0.045);
    // Back cushion, leaning back.
    k.boxC('sofaCushion', cw - 0.012, 0.4, 0.15, sx0 + (i + 0.5) * cw, S.seat + 0.19, z0 + bd + 0.07, 0.06, { rx: -0.14 });
  }
  // Corner: a back cushion along the end as well.
  for (const [e, sign] of [
    [ends.minX, -1],
    [ends.maxX, 1],
  ] as const) {
    if (e !== 'corner') continue;
    const xe = sign < 0 ? x0 + bd + 0.07 : x1 - bd - 0.07;
    k.boxC('sofaCushion', 0.15, 0.4, d - bd - 0.03, xe, S.seat + 0.19, (z0 + bd + z1) / 2, 0.06, { rz: sign * 0.14 });
  }
  // Throw pillows by the arms.
  const r = rng(p.frame.center.x * 7 + p.frame.center.y);
  for (const [e, sign] of [
    [ends.minX, -1],
    [ends.maxX, 1],
  ] as const) {
    if (e !== 'arm') continue;
    const px = sign < 0 ? sx0 + 0.24 : sx1 - 0.24;
    const mat: MaterialKey = r() < 0.5 ? 'accentMustard' : 'accentTeal';
    k.boxC(mat, 0.42, 0.42, 0.12, px, S.seat + 0.22, z0 + bd + 0.2, 0.06, { rx: -0.25, ry: sign * 0.25 });
  }
}

export function coffeeTable(p: Placement, k: Kit): void {
  const h = F().coffeeTable.height;
  const { w, d } = p.frame;
  k.box('walnut', -w / 2, w / 2, h - 0.035, h, -d / 2, d / 2, 0.012);
  k.box('walnut', -w / 2 + 0.06, w / 2 - 0.06, 0.1, 0.12, -d / 2 + 0.06, d / 2 - 0.06, 0.006);
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05])
    for (const z of [-d / 2 + 0.05, d / 2 - 0.05]) k.box('blackMetal', x - 0.013, x + 0.013, 0, h - 0.035, z - 0.013, z + 0.013, 0.003);
  bookStack(k, -w / 4, h, 0, 3, p.frame.center.x + 1, 0.2);
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.05, 0],
      [0.07, 0.06],
      [0.04, 0.16],
      [0.03, 0.2],
      [0, 0.19],
    ],
    w / 4,
    h,
    -0.05,
    24,
  );
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.11, 0],
      [0.13, 0.05],
      [0.12, 0.055],
      [0.1, 0.012],
      [0, 0.012],
    ],
    w / 4 - 0.18,
    h,
    0.1,
    28,
  );
  k.sphere('fruitOrange', 0.035, w / 4 - 0.19, h + 0.045, 0.1);
  k.sphere('fruitGreen', 0.033, w / 4 - 0.14, h + 0.043, 0.13);
}

export function tvUnit(p: Placement, k: Kit): void {
  const T = F().tvUnit;
  const { w, d } = p.frame;
  const h = T.height;
  const plinth = 0.06;
  k.box('blackMetal', -w / 2 + 0.05, w / 2 - 0.05, 0, plinth, -d / 2 + 0.05, d / 2 - 0.06, 0.003);
  k.box('whiteLacquer', -w / 2, w / 2, plinth, h - 0.025, -d / 2, d / 2 - 0.02, 0.006);
  k.box('oakWood', -w / 2 - 0.005, w / 2 + 0.005, h - 0.025, h, -d / 2, d / 2 + 0.005, 0.006);
  const n = Math.max(2, Math.round(w / 0.6));
  const fw = w / n;
  for (let i = 0; i < n; i++) {
    const fx0 = -w / 2 + i * fw + 0.003;
    const fx1 = -w / 2 + (i + 1) * fw - 0.003;
    k.box('whiteLacquer', fx0, fx1, plinth + 0.004, h - 0.03, d / 2 - 0.022, d / 2, 0.004);
    k.box('oakWood', (fx0 + fx1) / 2 - 0.07, (fx0 + fx1) / 2 + 0.07, h - 0.06, h - 0.045, d / 2, d / 2 + 0.012, 0.003);
  }
  // Decor on top.
  bookStack(k, -w / 2 + 0.35, h, 0, 4, p.frame.center.x + 3);
  k.lathe(
    'potWhite',
    [
      [0, 0],
      [0.06, 0],
      [0.075, 0.14],
      [0, 0.13],
    ],
    w / 2 - 0.3,
    h,
    0,
    20,
  );
  for (let i = 0; i < 5; i++) k.sphere('leafLight', 0.06, w / 2 - 0.3 + Math.cos(i * 1.3) * 0.05, h + 0.18 + (i % 2) * 0.05, Math.sin(i * 1.3) * 0.05, { sy: 0.8 });
  // Wall-mounted TV centred above.
  const tw = p.params.tvWidth ?? T.tvWidth;
  const th = (tw * 9) / 16;
  const zWall = -d / 2 - (Number.isFinite(p.backGap) ? p.backGap : 0);
  k.box('applianceBlack', -tw / 2, tw / 2, T.tvCentre - th / 2, T.tvCentre + th / 2, zWall + 0.012, zWall + 0.042, 0.004);
  k.box('tvScreen', -tw / 2 + 0.008, tw / 2 - 0.008, T.tvCentre - th / 2 + 0.008, T.tvCentre + th / 2 - 0.008, zWall + 0.042, zWall + 0.044, 0.0005);
}

export function diningTable(p: Placement, k: Kit): void {
  const h = F().diningTable.height;
  const { w, d } = p.frame;
  k.box('oakWood', -w / 2, w / 2, h - 0.04, h, -d / 2, d / 2, 0.01);
  k.box('oakWood', -w / 2 + 0.1, w / 2 - 0.1, h - 0.12, h - 0.04, -d / 2 + 0.1, d / 2 - 0.1, 0.004);
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) k.cyl('oakWood', 0.028, 0.02, h - 0.04, x, 0, z, 16);
  // Centrepiece: vase with stems.
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.06, 0],
      [0.08, 0.1],
      [0.045, 0.22],
      [0.05, 0.25],
      [0, 0.24],
    ],
    0,
    h,
    0,
    24,
  );
  for (let i = 0; i < 5; i++) {
    const a = i * 1.25;
    k.cyl('leaf', 0.004, 0.004, 0.32, Math.cos(a) * 0.03, h + 0.18, Math.sin(a) * 0.03, 5, { rx: Math.sin(a) * 0.25, rz: Math.cos(a) * 0.25 });
    k.sphere('leafLight', 0.035, Math.cos(a) * 0.09, h + 0.5 + (i % 2) * 0.04, Math.sin(a) * 0.09, { sy: 0.4 });
  }
}

/** Dining chair, fitted to the DXF footprint, facing +Z (the table). */
export function diningChair(p: Placement, k: Kit): void {
  const C = F().chair;
  const { w, d } = p.frame;
  const seat = C.seat;
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) {
    k.cyl('oakWood', 0.016, 0.013, seat - 0.05, x, 0, d / 2 - 0.03, 10);
    k.cyl('oakWood', 0.016, 0.013, C.back, x, 0, -d / 2 + 0.03, 10, { rx: -0.06 });
  }
  k.box('oakWood', -w / 2, w / 2, seat - 0.06, seat - 0.03, -d / 2, d / 2, 0.008);
  k.box('upholstery', -w / 2 + 0.01, w / 2 - 0.01, seat - 0.03, seat + 0.01, -d / 2 + 0.01, d / 2 - 0.01, 0.015);
  k.box('oakWood', -w / 2 + 0.02, w / 2 - 0.02, C.back - 0.2, C.back - 0.04, -d / 2 + 0.005, -d / 2 + 0.03, 0.008, { rx: -0.08 });
}

const RUGS: [MaterialKey, MaterialKey][] = [
  ['rugBeige', 'rugRust'],
  ['rugBlue', 'rugBeige'],
  ['rugRust', 'rugBeige'],
  ['towel', 'towelBlue'],
  ['rugDark', 'rugDark'],
  ['rugRust', 'rugDark'],
];

export function rug(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const t = p.height;
  const [outer, inner] = RUGS[(p.params.variant ?? 0) % RUGS.length];
  k.box(outer, -w / 2, w / 2, 0, t, -d / 2, d / 2, Math.min(0.004, t / 2), { shadow: false });
  const b = Math.min(0.1, Math.min(w, d) * 0.12);
  if (outer !== inner) k.box(inner, -w / 2 + b, w / 2 - b, t, t + 0.0015, -d / 2 + b, d / 2 - b, 0, { shadow: false });
}

export function floorLamp(_p: Placement, k: Kit): void {
  k.cyl('blackMetal', 0.15, 0.16, 0.02, 0, 0, 0, 28);
  k.cyl('blackMetal', 0.011, 0.011, 1.3, 0, 0.02, 0, 10);
  k.lathe(
    'lampShade',
    [
      [0.2, 0],
      [0.15, 0.3],
    ],
    0,
    1.24,
    0,
    32,
    { shadow: false },
  );
  k.sphere('bulb', 0.035, 0, 1.38, 0, { shadow: false });
}

/** Pendant: canopy, cord, brass dome, bulb. Local y is absolute height. */
export function pendant(p: Placement, k: Kit): void {
  const top = CONFIG.heights.ceiling;
  const bottom = p.params.dropTo ?? p.elevation;
  k.cyl('blackMetal', 0.05, 0.05, 0.02, 0, top - 0.02, 0, 20, { shadow: false });
  k.cyl('blackMetal', 0.003, 0.003, top - bottom - 0.2, 0, bottom + 0.2, 0, 6, { shadow: false });
  k.lathe(
    'brass',
    [
      [0.012, 0.2],
      [0.05, 0.19],
      [0.12, 0.12],
      [0.16, 0.02],
      [0.165, 0],
    ],
    0,
    bottom,
    0,
    32,
    { shadow: false },
  );
  k.lathe(
    'lampShade',
    [
      [0.158, 0.004],
      [0.115, 0.115],
      [0.045, 0.18],
    ],
    0,
    bottom,
    0,
    32,
    { shadow: false },
  );
  k.sphere('bulb', 0.04, 0, bottom + 0.06, 0, { shadow: false });
}
