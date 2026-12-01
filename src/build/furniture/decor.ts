/**
 * Decor: potted plants, curtains (folded panels + rod), framed wall art with generated
 * abstract canvases, balcony bistro set and planters.
 */
import * as THREE from 'three';
import type { Placement } from '../../plan/furniture';
import type { MaterialLibrary } from '../materials';
import { type Kit, pottedPlant, rng } from './parts';

export function plant(p: Placement, k: Kit): void {
  const seed = p.frame.center.x * 13.7 + p.frame.center.y * 7.1;
  const kind = Math.floor(seed * 10) % 2;
  pottedPlant(k, 0, 0, p.height, seed, kind, kind ? 'potWhite' : 'terracotta', 0.17);
}

const folds = new Map<string, THREE.BufferGeometry>();
/** A gathered curtain panel: a plane with sinusoidal folds. */
function panelGeometry(width: number, drop: number): THREE.BufferGeometry {
  const key = `${width.toFixed(3)}:${drop.toFixed(3)}`;
  let g = folds.get(key);
  if (!g) {
    g = new THREE.PlaneGeometry(width, drop, 28, 1);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) / width + 0.5) * Math.PI * 7;
      pos.setZ(i, Math.sin(u) * 0.032);
    }
    g.computeVertexNormals();
    folds.set(key, g);
  }
  return g;
}

export function curtain(p: Placement, k: Kit): void {
  const { w } = p.frame;
  const rod = p.params.rod ?? p.height;
  const bottom = p.params.bottom ?? 0.03;
  const pw = Math.min(0.42, (w - (p.params.windowWidth ?? w)) / 2 + 0.16);
  k.rod('blackMetal', 0.011, w, 0, rod, 0, { rz: Math.PI / 2 });
  for (const s of [-1, 1]) {
    k.sphere('blackMetal', 0.02, s * (w / 2 + 0.01), rod, 0);
    k.rod('blackMetal', 0.007, 0.1, s * (w / 2 - 0.12), rod, -0.05, { rx: Math.PI / 2 });
    const drop = rod - 0.03 - bottom;
    k.add(panelGeometry(pw, drop), 'curtain', s * (w / 2 - pw / 2 - 0.01), bottom + drop / 2, 0.035, { shadow: true });
  }
}

const PALETTE = ['#b4643d', '#9aa98c', '#2f4c6e', '#c9a160', '#3a3a3a', '#d9b8a8', '#6e7f8a'];

/** Abstract composition drawn on a canvas (no image assets needed). */
function canvasTexture(seed: number, aspect: number): THREE.CanvasTexture {
  const W = 512;
  const H = Math.round(W * aspect);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const r = rng(seed + 0.37);
  g.fillStyle = '#efe9df';
  g.fillRect(0, 0, W, H);
  const pick = (): string => PALETTE[Math.floor(r() * PALETTE.length)];
  const style = seed % 3;
  if (style === 0) {
    // Overlapping discs and an arc.
    for (let i = 0; i < 4; i++) {
      g.globalAlpha = 0.85;
      g.fillStyle = pick();
      g.beginPath();
      g.arc(W * (0.2 + r() * 0.6), H * (0.2 + r() * 0.6), W * (0.12 + r() * 0.22), 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.strokeStyle = '#2b2b2b';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(W * 0.5, H * 1.05, W * 0.55, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
  } else if (style === 1) {
    // Colour-field blocks.
    let y = 0;
    while (y < H) {
      const bh = H * (0.15 + r() * 0.3);
      g.fillStyle = pick();
      g.fillRect(W * 0.08, y + H * 0.04, W * 0.84, bh - H * 0.04);
      y += bh;
    }
  } else {
    // Line landscape.
    for (let i = 0; i < 5; i++) {
      g.fillStyle = pick();
      g.beginPath();
      const base = H * (0.35 + i * 0.13);
      g.moveTo(0, H);
      for (let x = 0; x <= W; x += 16) g.lineTo(x, base + Math.sin(x / (40 + i * 25) + i) * H * 0.06);
      g.lineTo(W, H);
      g.fill();
    }
    g.fillStyle = '#c9a160';
    g.beginPath();
    g.arc(W * 0.72, H * 0.24, W * 0.09, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function art(p: Placement, k: Kit, materials: MaterialLibrary): void {
  const { w, d } = p.frame;
  const h = p.height;
  const y = p.elevation;
  const z0 = -d / 2;
  k.box('artFrame', -w / 2, w / 2, y - h / 2, y + h / 2, z0, z0 + 0.03, 0.004);
  k.box('linen', -w / 2 + 0.025, w / 2 - 0.025, y - h / 2 + 0.025, y + h / 2 - 0.025, z0 + 0.03, z0 + 0.032, 0.001, { shadow: false });
  const cw = w - 0.16;
  const ch = h - 0.16;
  const mat = new THREE.MeshStandardMaterial({ map: canvasTexture(p.params.variant ?? 0, ch / cw), roughness: 0.85, clippingPlanes: [materials.cutPlane], clipShadows: true });
  materials.register(mat);
  const canvas = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), mat);
  canvas.position.set(0, y, z0 + 0.0335);
  canvas.receiveShadow = true;
  canvas.name = 'art-canvas';
  k.custom.push(canvas);
}

export function balconyTable(p: Placement, k: Kit): void {
  const r = p.frame.w / 2;
  k.cyl('blackMetal', 0.22, 0.24, 0.025, 0, 0, 0, 28);
  k.cyl('blackMetal', 0.022, 0.022, 0.7, 0, 0.025, 0, 12);
  k.cyl('outdoorWood', r, r, 0.025, 0, 0.715, 0, 36);
  k.lathe(
    'ceramic',
    [
      [0, 0],
      [0.035, 0],
      [0.04, 0.08],
      [0.036, 0.08],
      [0.033, 0.006],
      [0, 0.006],
    ],
    0.1,
    0.74,
    -0.05,
    18,
  );
  k.lathe(
    'potWhite',
    [
      [0, 0],
      [0.045, 0],
      [0.055, 0.08],
      [0, 0.075],
    ],
    -0.1,
    0.74,
    0.08,
    18,
  );
  for (let i = 0; i < 5; i++) k.sphere('leafLight', 0.035, -0.1 + Math.cos(i * 1.2) * 0.03, 0.85 + (i % 2) * 0.02, 0.08 + Math.sin(i * 1.2) * 0.03, { sy: 0.7 });
}

/** Folding bistro chair facing +Z. */
export function balconyChair(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) {
    k.rod('blackMetal', 0.01, 0.62, x, 0.3, 0, { rx: 0.5 });
    k.rod('blackMetal', 0.01, 0.62, x, 0.3, 0, { rx: -0.5 });
    k.rod('blackMetal', 0.01, 0.42, x, 0.65, -d / 2 + 0.05, { rx: -0.15 });
  }
  for (let i = 0; i < 4; i++) {
    const z = -d / 2 + 0.06 + i * ((d - 0.1) / 4);
    k.box('outdoorWood', -w / 2 + 0.02, w / 2 - 0.02, 0.44, 0.465, z, z + (d - 0.14) / 4, 0.004);
  }
  for (let i = 0; i < 3; i++) k.box('outdoorWood', -w / 2 + 0.03, w / 2 - 0.03, 0.58 + i * 0.08, 0.64 + i * 0.08, -d / 2 + 0.02, -d / 2 + 0.04, 0.004, { rx: -0.15 });
}

export function planter(p: Placement, k: Kit): void {
  const { w, d } = p.frame;
  const seed = p.frame.center.x * 3.3;
  const r = rng(seed);
  k.box('slabEdge', -w / 2, w / 2, 0, 0.38, -d / 2, d / 2, 0.012);
  k.box('soil', -w / 2 + 0.025, w / 2 - 0.025, 0.38, 0.385, -d / 2 + 0.025, d / 2 - 0.025, 0.002, { shadow: false });
  const n = Math.max(3, Math.round(w / 0.18));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n + (r() - 0.5) * 0.04;
    const s = 0.09 + r() * 0.06;
    k.sphere(i % 2 ? 'leaf' : 'leafLight', s, x, 0.42 + s * 0.6 + r() * 0.12, (r() - 0.5) * 0.08, { sy: 0.9 }, 1);
  }
}
