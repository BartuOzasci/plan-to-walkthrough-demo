/**
 * Procedural, tileable PBR texture sets (colour, normal, roughness). Pure TypeScript — no DOM —
 * so the same code writes the PNGs in /public/textures (scripts/make-textures.ts, released as
 * CC0) and regenerates a set in the browser when its files are missing.
 *
 * Images are row-major, top row first (like PNG). Normal maps use the OpenGL convention
 * (+G = up in the image). Roughness maps are absolute values (the material's roughness is set to
 * 1 while a map is applied); colour maps are sRGB.
 */

export type TextureSetKey =
  | 'oakFloor'
  | 'porcelain'
  | 'bathTile'
  | 'subway'
  | 'plaster'
  | 'facadePlaster'
  | 'concrete'
  | 'deck'
  | 'woodGrain'
  | 'fabric'
  | 'rug'
  | 'stone'
  | 'grass'
  | 'cityFacade';

export interface ProceduralSpec {
  /** Pixels per side. */
  size: number;
  /** Metres covered by one repeat of the texture. */
  metres: number;
  /** True: the colour map is near-neutral and the material's colour tints it. */
  tinted: boolean;
  /** Normal map strength (height units per pixel). */
  normalStrength: number;
}

export const PROCEDURAL: Record<TextureSetKey, ProceduralSpec> = {
  oakFloor: { size: 1024, metres: 1.2, tinted: false, normalStrength: 2.2 },
  porcelain: { size: 1024, metres: 1.2, tinted: true, normalStrength: 3.0 },
  bathTile: { size: 1024, metres: 1.2, tinted: true, normalStrength: 3.0 },
  subway: { size: 512, metres: 0.6, tinted: true, normalStrength: 3.0 },
  plaster: { size: 512, metres: 1.5, tinted: true, normalStrength: 0.9 },
  facadePlaster: { size: 512, metres: 1.0, tinted: true, normalStrength: 1.6 },
  concrete: { size: 512, metres: 2.0, tinted: true, normalStrength: 1.2 },
  deck: { size: 1024, metres: 1.4, tinted: false, normalStrength: 2.5 },
  woodGrain: { size: 512, metres: 0.8, tinted: true, normalStrength: 0.8 },
  fabric: { size: 512, metres: 0.2, tinted: true, normalStrength: 1.4 },
  rug: { size: 512, metres: 0.4, tinted: true, normalStrength: 2.0 },
  stone: { size: 512, metres: 1.0, tinted: true, normalStrength: 0.4 },
  grass: { size: 512, metres: 3.0, tinted: true, normalStrength: 1.5 },
  cityFacade: { size: 512, metres: 12.0, tinted: true, normalStrength: 1.0 },
};

export interface TextureImages {
  size: number;
  /** RGBA, sRGB colour. */
  color: Uint8Array;
  /** RGBA, tangent-space normal. */
  normal: Uint8Array;
  /** RGBA, roughness in every channel (three.js reads G). */
  roughness: Uint8Array;
  /** RGBA emissive mask (only the city façade: lit windows). */
  emissive?: Uint8Array;
}

// ---- noise --------------------------------------------------------------------------------------

function hash(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number): number => t * t * (3 - 2 * t);
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number): number => fade(clamp01((v - a) / (b - a)));

/** Periodic value noise: lattice of fx × fy cells over the unit square. */
function vnoise(u: number, v: number, fx: number, fy: number, seed: number): number {
  const x = u * fx;
  const y = v * fy;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = fade(x - x0);
  const ty = fade(y - y0);
  const a = hash(mod(x0, fx), mod(y0, fy), seed);
  const b = hash(mod(x0 + 1, fx), mod(y0, fy), seed);
  const c = hash(mod(x0, fx), mod(y0 + 1, fy), seed);
  const d = hash(mod(x0 + 1, fx), mod(y0 + 1, fy), seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Periodic fBm in [0, 1]. */
function fbm(u: number, v: number, fx: number, fy: number, octaves: number, seed: number, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u, v, fx << o, fy << o, seed + o * 17);
    norm += amp;
    amp *= gain;
  }
  return sum / norm;
}

/** Periodic cellular noise: distance to the nearest feature point (cells × cells grid). */
function worley(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let best = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = cx + i;
      const gy = cy + j;
      const px = gx + hash(mod(gx, cells), mod(gy, cells), seed);
      const py = gy + hash(mod(gx, cells), mod(gy, cells), seed + 1);
      const d = (px - x) * (px - x) + (py - y) * (py - y);
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

// ---- assembly -------------------------------------------------------------------------------------

interface Fields {
  /** Linear-ish display colour, 0..1 per channel (written as sRGB). */
  rgb: Float32Array;
  height: Float32Array;
  rough: Float32Array;
  emissive?: Float32Array;
}

type Sampler = (u: number, v: number, out: { r: number; g: number; b: number; h: number; ro: number; e: number }) => void;

function sampleAll(size: number, fn: Sampler, withEmissive = false): Fields {
  const n = size * size;
  const f: Fields = { rgb: new Float32Array(n * 3), height: new Float32Array(n), rough: new Float32Array(n) };
  if (withEmissive) f.emissive = new Float32Array(n);
  const o = { r: 0, g: 0, b: 0, h: 0, ro: 0, e: 0 };
  for (let y = 0; y < size; y++) {
    // Top row = v → 1 (texture coordinates grow upwards).
    const v = 1 - (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      o.e = 0;
      fn(u, v, o);
      const i = y * size + x;
      f.rgb[i * 3] = o.r;
      f.rgb[i * 3 + 1] = o.g;
      f.rgb[i * 3 + 2] = o.b;
      f.height[i] = o.h;
      f.rough[i] = o.ro;
      if (f.emissive) f.emissive[i] = o.e;
    }
  }
  return f;
}

const byte = (v: number): number => Math.round(clamp01(v) * 255);

function toImages(size: number, f: Fields, strength: number): TextureImages {
  const n = size * size;
  const color = new Uint8Array(n * 4);
  const normal = new Uint8Array(n * 4);
  const roughness = new Uint8Array(n * 4);
  const emissive = f.emissive ? new Uint8Array(n * 4) : undefined;
  const h = f.height;
  for (let y = 0; y < size; y++) {
    const yu = mod(y - 1, size); // row above = +v
    const yd = mod(y + 1, size);
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const xl = mod(x - 1, size);
      const xr = mod(x + 1, size);
      const dhdu = (h[y * size + xr] - h[y * size + xl]) * 0.5 * strength * size * 0.01;
      const dhdv = (h[yu * size + x] - h[yd * size + x]) * 0.5 * strength * size * 0.01;
      let nx = -dhdu;
      let ny = -dhdv;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      color[i * 4] = byte(f.rgb[i * 3]);
      color[i * 4 + 1] = byte(f.rgb[i * 3 + 1]);
      color[i * 4 + 2] = byte(f.rgb[i * 3 + 2]);
      color[i * 4 + 3] = 255;
      normal[i * 4] = byte(nx * 0.5 + 0.5);
      normal[i * 4 + 1] = byte(ny * 0.5 + 0.5);
      normal[i * 4 + 2] = byte(nz * 0.5 + 0.5);
      normal[i * 4 + 3] = 255;
      const r = byte(f.rough[i]);
      roughness[i * 4] = r;
      roughness[i * 4 + 1] = r;
      roughness[i * 4 + 2] = r;
      roughness[i * 4 + 3] = 255;
      if (emissive && f.emissive) {
        const e = byte(f.emissive[i]);
        emissive[i * 4] = e;
        emissive[i * 4 + 1] = byte(f.emissive[i] * 0.86);
        emissive[i * 4 + 2] = byte(f.emissive[i] * 0.62);
        emissive[i * 4 + 3] = 255;
      }
    }
  }
  return { size, color, normal, roughness, emissive };
}

// ---- generators -----------------------------------------------------------------------------------

/** Rectangular tiles with grout: returns [inTile 0..1 (1 = face), tile column, tile row, edge distance]. */
function tiles(u: number, v: number, cols: number, rows: number, grout: number, bond: number): [number, number, number, number] {
  const row = Math.floor(v * rows);
  const shift = (row % 2) * bond;
  const x = mod(u * cols + shift, cols);
  const col = Math.floor(x);
  const fx = x - col;
  const fy = v * rows - row;
  // Grout half-width in tile units along each axis.
  const gx = (grout * cols) / 2;
  const gy = (grout * rows) / 2;
  const ex = Math.min(fx, 1 - fx) / Math.max(gx, 1e-6);
  const ey = Math.min(fy, 1 - fy) / Math.max(gy, 1e-6);
  const e = Math.min(ex, ey);
  return [smooth(0.9, 1.35, e), col, row, e];
}

const GENERATORS: Record<TextureSetKey, (spec: ProceduralSpec) => Fields> = {
  oakFloor: ({ size, metres }) => {
    const rows = Math.round(metres / 0.15); // 15 cm planks
    return sampleAll(size, (u, v, o) => {
      const row = Math.floor(v * rows);
      const joint = hash(row, 3, 11);
      const seg = u < joint ? 0 : 1;
      const plank = hash(row, seg, 5);
      const fy = v * rows - row;
      const du = Math.min(Math.abs(u - joint), 1 - Math.abs(u - joint)) * metres; // metres to the joint
      const dv = Math.min(fy, 1 - fy) * (metres / rows);
      const gap = Math.min(du, dv);
      const groove = smooth(0.0006, 0.0018, gap);
      const warp = fbm(u, v, 3, 12, 3, 40 + row) * 0.8;
      const ring = 0.5 + 0.5 * Math.sin((fy * 7 + warp * 6 + plank * 9) * Math.PI);
      const fine = fbm(u, v, 6, 384, 3, 90 + seg);
      const streak = fbm(u, v, 3, 96, 3, 120 + row);
      const tone = 0.93 + plank * 0.12 - ring * 0.06 - fine * 0.09 - streak * 0.05;
      o.r = (0.72 * tone) * (0.55 + 0.45 * groove);
      o.g = (0.52 * tone) * (0.55 + 0.45 * groove);
      o.b = (0.33 * tone) * (0.55 + 0.45 * groove);
      o.h = groove * 0.6 + fine * 0.05 + ring * 0.03;
      o.ro = 0.42 + fine * 0.12 + (1 - groove) * 0.3 + plank * 0.06;
    });
  },

  porcelain: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const [face, c, r] = tiles(u, v, 2, 2, 0.0025, 0);
      const cloud = fbm(u, v, 4, 4, 5, 3 + c * 7 + r * 13);
      const vein = Math.pow(1 - Math.abs(fbm(u, v, 3, 3, 4, 50 + c + r * 5) - 0.5) * 2, 18);
      const tile = 0.94 + (hash(c, r, 9) - 0.5) * 0.03 - cloud * 0.05 - vein * 0.05;
      const grout = 0.62;
      const t = face;
      const l = tile * t + grout * (1 - t);
      o.r = l;
      o.g = l;
      o.b = l * 0.99;
      o.h = t * 0.5 + cloud * 0.01;
      o.ro = 0.22 * t + 0.85 * (1 - t) + cloud * 0.05;
    }),

  bathTile: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      // 60 × 30 cm tiles, stack bond: 2 columns × 4 rows per 1.2 m.
      const [face, c, r, e] = tiles(u, v, 2, 4, 0.0018, 0);
      const bevel = smooth(1, 4, e);
      const wave = fbm(u, v, 6, 6, 3, 31 + c + r * 3);
      const l = (0.95 + (hash(c, r, 4) - 0.5) * 0.025 - wave * 0.02) * face + 0.7 * (1 - face);
      o.r = l;
      o.g = l;
      o.b = l;
      o.h = face * (0.4 + 0.1 * bevel) + wave * 0.006;
      o.ro = 0.1 * face + 0.8 * (1 - face) + wave * 0.04;
    }),

  subway: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      // 15 × 7.5 cm bricks in running bond, 4 × 8 per 0.6 m.
      const [face, c, r, e] = tiles(u, v, 4, 8, 0.004, 0.5);
      const bevel = smooth(1, 3.5, e);
      const glaze = fbm(u, v, 8, 8, 3, 7 + c * 3 + r);
      const l = (0.95 + (hash(c, r, 2) - 0.5) * 0.06 - glaze * 0.03) * face + 0.72 * (1 - face);
      o.r = l;
      o.g = l;
      o.b = l;
      o.h = face * (0.3 + 0.2 * bevel) + glaze * 0.01;
      o.ro = 0.08 * face + 0.75 * (1 - face) + glaze * 0.04;
    }),

  plaster: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const stipple = fbm(u, v, 48, 48, 3, 5);
      const broad = fbm(u, v, 3, 3, 4, 9);
      const l = 0.965 - broad * 0.035 - stipple * 0.02;
      o.r = l;
      o.g = l;
      o.b = l;
      o.h = stipple * 0.5 + broad * 0.2;
      o.ro = 0.84 + stipple * 0.1 + broad * 0.04;
    }),

  facadePlaster: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const grain = fbm(u, v, 96, 96, 2, 13);
      const pits = smooth(0.18, 0.05, worley(u, v, 40, 3));
      const broad = fbm(u, v, 2, 2, 5, 21);
      const streak = fbm(u, v, 12, 2, 3, 61) * 0.5;
      const l = 0.95 - broad * 0.07 - grain * 0.05 - pits * 0.08 - streak * 0.04;
      o.r = l;
      o.g = l * 0.99;
      o.b = l * 0.97;
      o.h = grain * 0.5 - pits * 0.4 + broad * 0.1;
      o.ro = 0.9 + grain * 0.08;
    }),

  concrete: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const broad = fbm(u, v, 3, 3, 5, 71);
      const fine = fbm(u, v, 64, 64, 2, 72);
      const pores = smooth(0.12, 0.03, worley(u, v, 28, 73));
      const l = 0.92 - broad * 0.12 - fine * 0.05 - pores * 0.12;
      o.r = l;
      o.g = l;
      o.b = l * 0.98;
      o.h = fine * 0.3 - pores * 0.5 + broad * 0.1;
      o.ro = 0.82 + fine * 0.12;
    }),

  deck: ({ size, metres }) => {
    const boards = Math.round(metres / 0.14);
    return sampleAll(size, (u, v, o) => {
      const row = Math.floor(v * boards);
      const fy = v * boards - row;
      const across = fy * (metres / boards);
      const gap = smooth(0.0, 0.004, Math.min(across, metres / boards - across) - 0.003);
      const board = hash(row, 1, 15);
      const rib = 0.5 + 0.5 * Math.cos(fy * Math.PI * 2 * 9);
      const grain = fbm(u, v, 4, 60, 3, 200 + row);
      const weather = fbm(u, v, 2, 8, 4, 300);
      const tone = (0.85 + board * 0.25 - grain * 0.18 - weather * 0.1) * (0.25 + 0.75 * gap);
      o.r = 0.6 * tone;
      o.g = 0.43 * tone;
      o.b = 0.29 * tone;
      o.h = gap * (0.6 + rib * 0.1) + grain * 0.04;
      o.ro = 0.62 + grain * 0.2 + (1 - gap) * 0.2;
    });
  },

  woodGrain: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const warp = fbm(u, v, 2, 6, 3, 400) * 3;
      const ring = 0.5 + 0.5 * Math.sin((v * 22 + warp) * Math.PI * 2);
      const fine = fbm(u, v, 12, 220, 2, 401);
      const fleck = fbm(u, v, 30, 60, 2, 402);
      const l = 0.92 - ring * 0.12 - fine * 0.12 + fleck * 0.04;
      o.r = l * 1.02;
      o.g = l;
      o.b = l * 0.95;
      o.h = fine * 0.3 + ring * 0.1;
      o.ro = 0.48 + fine * 0.14 + ring * 0.06;
    }),

  fabric: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      // Plain weave: 120 threads per repeat each way.
      const n = 120;
      const wu = 0.5 + 0.5 * Math.sin(u * n * Math.PI * 2);
      const wv = 0.5 + 0.5 * Math.sin(v * n * Math.PI * 2);
      const over = (Math.floor(u * n) + Math.floor(v * n)) % 2 === 0;
      const thread = over ? wu : wv;
      const slub = fbm(u, v, 6, 30, 2, 500) * 0.5 + fbm(u, v, 30, 6, 2, 501) * 0.5;
      const l = 0.9 - (1 - thread) * 0.12 - slub * 0.08;
      o.r = l;
      o.g = l;
      o.b = l;
      o.h = thread * 0.5 + slub * 0.15;
      o.ro = 0.88 + (1 - thread) * 0.1;
    }),

  rug: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const loops = 1 - worley(u, v, 90, 600);
      const pile = fbm(u, v, 40, 40, 3, 601);
      const mottle = fbm(u, v, 4, 4, 4, 602);
      const l = 0.82 + loops * 0.12 - pile * 0.12 - mottle * 0.06;
      o.r = l;
      o.g = l;
      o.b = l;
      o.h = loops * 0.6 + pile * 0.3;
      o.ro = 0.95;
    }),

  stone: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const base = fbm(u, v, 6, 6, 4, 700);
      const speck = smooth(0.1, 0.03, worley(u, v, 70, 701));
      const dark = smooth(0.08, 0.02, worley(u, v, 45, 702));
      const l = 0.96 - base * 0.04 + speck * 0.03 - dark * 0.2;
      o.r = l;
      o.g = l;
      o.b = l * 0.99;
      o.h = base * 0.1;
      o.ro = 0.16 + base * 0.06 + dark * 0.05;
    }),

  grass: ({ size }) =>
    sampleAll(size, (u, v, o) => {
      const blades = fbm(u, v, 128, 128, 2, 800);
      const patches = fbm(u, v, 3, 3, 4, 801);
      const dry = smooth(0.55, 0.75, fbm(u, v, 5, 5, 3, 802));
      const l = 0.8 + blades * 0.26 - patches * 0.07;
      o.r = l * (1 + dry * 0.35);
      o.g = l;
      o.b = l * (1 - dry * 0.2);
      o.h = blades;
      o.ro = 0.95;
    }),

  cityFacade: ({ size, metres }) => {
    // 4 storeys × 4 bays per repeat (3 m each); window = 1.6 × 1.5 m.
    const cells = Math.round(metres / 3);
    return sampleAll(
      size,
      (u, v, o) => {
        const cx = u * cells;
        const cy = v * cells;
        const ix = Math.floor(cx);
        const iy = Math.floor(cy);
        const fx = cx - ix;
        const fy = cy - iy;
        const win = smooth(0.0, 0.02, Math.min(fx - 0.23, 0.77 - fx)) * smooth(0.0, 0.02, Math.min(fy - 0.3, 0.8 - fy));
        const dirt = fbm(u, v, 4, 4, 3, 900);
        const wall = 0.9 - dirt * 0.12;
        const glass = 0.18 + hash(ix, iy, 901) * 0.12;
        const l = wall * (1 - win) + glass * win;
        o.r = l;
        o.g = l;
        o.b = l * (1 + win * 0.15);
        o.h = (1 - win) * 0.5;
        o.ro = 0.9 * (1 - win) + 0.08 * win;
        const lit = hash(ix, iy, 902) < 0.42 ? 0.45 + hash(ix, iy, 903) * 0.55 : 0;
        o.e = win * lit;
      },
      true,
    );
  },
};

/** Generate one set. */
export function generateTextureSet(key: TextureSetKey): TextureImages {
  const spec = PROCEDURAL[key];
  return toImages(spec.size, GENERATORS[key](spec), spec.normalStrength);
}

export const TEXTURE_SET_KEYS = Object.keys(PROCEDURAL) as TextureSetKey[];
