/**
 * Writes the procedural PBR texture sets to public/textures/<set>/{color,normal,roughness}.png
 * plus public/textures/manifest.json, which the app reads at start-up.
 *
 *   npm run textures
 *
 * The images are generated here and released under CC0 1.0. Sets listed in
 * public/textures/scanned.json (scanned CC0 maps, e.g. from Poly Haven) take their place in the
 * manifest; the generated files stay as each set's fallback.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { generateTextureSet, PROCEDURAL, TEXTURE_SET_KEYS, type TextureImages } from '../src/textures/procedural';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'textures');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** PNG from RGBA input, written with `channels` (1 = grey, 3 = RGB) and Paeth filtering. */
function png(rgba: Uint8Array, size: number, channels: 1 | 3): Buffer {
  const stride = size * channels;
  const raw = new Uint8Array((stride + 1) * size);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < channels; c++) cur[x * channels + c] = rgba[(y * size + x) * 4 + c];
    }
    const o = y * (stride + 1);
    raw[o] = 4; // Paeth
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      raw[o + 1 + i] = (cur[i] - pred) & 0xff;
    }
    prev.set(cur);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 1 ? 0 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from(raw), { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

interface ManifestEntry {
  color: string;
  normal: string;
  roughness: string;
  emissive?: string;
  metres: number;
  tinted: boolean;
  source?: string;
  /** Generated files used when the scanned ones fail to load. */
  fallback?: Omit<ManifestEntry, 'fallback' | 'source'>;
}

const manifest: { license: string; generator: string; sets: Record<string, ManifestEntry> } = {
  license: 'CC0-1.0',
  generator: 'scripts/make-textures.ts (procedural)',
  sets: {},
};

let total = 0;
for (const key of TEXTURE_SET_KEYS) {
  const t0 = Date.now();
  const img: TextureImages = generateTextureSet(key);
  const dir = join(root, key);
  mkdirSync(dir, { recursive: true });
  const files: [string, Buffer][] = [
    ['color.png', png(img.color, img.size, 3)],
    ['normal.png', png(img.normal, img.size, 3)],
    ['roughness.png', png(img.roughness, img.size, 1)],
  ];
  if (img.emissive) files.push(['emissive.png', png(img.emissive, img.size, 3)]);
  let bytes = 0;
  for (const [name, buf] of files) {
    writeFileSync(join(dir, name), buf);
    bytes += buf.length;
  }
  total += bytes;
  const spec = PROCEDURAL[key];
  manifest.sets[key] = {
    color: `${key}/color.png`,
    normal: `${key}/normal.png`,
    roughness: `${key}/roughness.png`,
    ...(img.emissive ? { emissive: `${key}/emissive.png` } : {}),
    metres: spec.metres,
    tinted: spec.tinted,
  };
  console.log(`${key.padEnd(14)} ${img.size}px  ${(bytes / 1024).toFixed(0).padStart(5)} KB  ${Date.now() - t0} ms`);
}
// Scanned sets (public/textures/scanned.json) replace the generated ones, which become fallbacks.
const scannedFile = join(root, 'scanned.json');
if (existsSync(scannedFile)) {
  const scanned = JSON.parse(readFileSync(scannedFile, 'utf8')) as { sets: Record<string, Partial<ManifestEntry>> };
  for (const [key, entry] of Object.entries(scanned.sets)) {
    const generated = manifest.sets[key];
    if (!generated) continue;
    manifest.sets[key] = { ...generated, ...entry, fallback: generated } as ManifestEntry;
    console.log(`${key.padEnd(14)} → scanned (${entry.source ?? 'scanned.json'})`);
  }
}
writeFileSync(join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(
  join(root, 'LICENSE.txt'),
  'The texture sets in this folder were generated procedurally by scripts/make-textures.ts.\n' +
    'They are dedicated to the public domain under CC0 1.0 Universal:\n' +
    'https://creativecommons.org/publicdomain/zero/1.0/\n' +
    '\n' +
    'The scanned sets in ph/ come from Poly Haven (https://polyhaven.com), also CC0 1.0:\n' +
    'laminate_floor_02, marble_01, floor_tiles_02, brushed_concrete, fabric_pattern_05.\n',
);
console.log(`total ${(total / 1024 / 1024).toFixed(1)} MB → ${root}`);
