/**
 * PBR texture sets for the materials. Files are listed in public/textures/manifest.json
 * (written by `npm run textures`; any entry can point at scanned CC0 maps instead). A set whose
 * files are missing is regenerated procedurally in the browser; if that is disabled too, the
 * material keeps its flat colour.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { generateTextureSet, PROCEDURAL, type TextureImages, type TextureSetKey } from '../textures/procedural';

export interface TextureSet {
  key: TextureSetKey;
  color: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
  emissive: THREE.Texture | null;
  /** Metres covered by one repeat (geometry UVs are in metres). */
  metres: number;
  /** Colour map is neutral: the material colour tints it. */
  tinted: boolean;
  source: 'file' | 'procedural';
}

interface ManifestEntry {
  color: string;
  normal: string;
  roughness: string;
  emissive?: string;
  metres?: number;
  tinted?: boolean;
}

function prepare(t: THREE.Texture, srgb: boolean, anisotropy: number): THREE.Texture {
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** RGBA rows top-first → DataTexture (rows bottom-first, like a flipped image). */
function dataTexture(rgba: Uint8Array, size: number): THREE.DataTexture {
  const flipped = new Uint8Array(rgba.length);
  const row = size * 4;
  for (let y = 0; y < size; y++) flipped.set(rgba.subarray(y * row, (y + 1) * row), (size - 1 - y) * row);
  return new THREE.DataTexture(flipped, size, size, THREE.RGBAFormat);
}

export class TextureLibrary {
  readonly sets = new Map<TextureSetKey, TextureSet>();
  /** Per set: where it came from, or why it is flat. */
  readonly report: { key: TextureSetKey; source: 'file' | 'procedural' | 'flat'; note?: string }[] = [];

  static async load(renderer: THREE.WebGLRenderer, keys: Iterable<TextureSetKey>, onStep?: (text: string) => Promise<void>): Promise<TextureLibrary> {
    const lib = new TextureLibrary();
    const T = CONFIG.textures;
    if (!T.enabled) return lib;
    const anisotropy = Math.min(T.anisotropy, renderer.capabilities.getMaxAnisotropy());
    const base = import.meta.env.BASE_URL;
    let manifest: Record<string, ManifestEntry> = {};
    try {
      const res = await fetch(`${base}${T.manifest}`);
      if (res.ok) manifest = ((await res.json()) as { sets?: Record<string, ManifestEntry> }).sets ?? {};
      else console.warn(`[textures] ${T.manifest}: HTTP ${res.status} — using procedural textures`);
    } catch (err) {
      console.warn(`[textures] ${T.manifest} could not be read — using procedural textures`, err);
    }
    const dir = T.manifest.replace(/[^/]*$/, '');
    const loader = new THREE.TextureLoader();
    const fromFile = (path: string, srgb: boolean): Promise<THREE.Texture> => loader.loadAsync(`${base}${dir}${path}`).then((t) => prepare(t, srgb, anisotropy));

    const unique = [...new Set(keys)];
    await Promise.all(
      unique.map(async (key) => {
        const entry = manifest[key];
        if (entry) {
          try {
            const [color, normal, roughness, emissive] = await Promise.all([
              fromFile(entry.color, true),
              fromFile(entry.normal, false),
              fromFile(entry.roughness, false),
              entry.emissive ? fromFile(entry.emissive, true) : Promise.resolve(null),
            ]);
            lib.sets.set(key, {
              key,
              color,
              normal,
              roughness,
              emissive,
              metres: entry.metres ?? PROCEDURAL[key].metres,
              tinted: entry.tinted ?? PROCEDURAL[key].tinted,
              source: 'file',
            });
            lib.report.push({ key, source: 'file' });
            return;
          } catch (err) {
            console.warn(`[textures] ${key}: files missing or unreadable`, err);
          }
        }
        if (!T.proceduralFallback) {
          lib.report.push({ key, source: 'flat', note: 'no files, procedural fallback disabled' });
          return;
        }
        // Generated after the file loads so the loading screen can update in between.
        lib.report.push({ key, source: 'procedural', note: entry ? 'files failed to load' : 'not in the manifest' });
      }),
    );
    for (const r of lib.report) {
      if (r.source !== 'procedural') continue;
      await onStep?.(`Generating the ${r.key} texture…`);
      const img: TextureImages = generateTextureSet(r.key);
      const spec = PROCEDURAL[r.key];
      lib.sets.set(r.key, {
        key: r.key,
        color: prepare(dataTexture(img.color, img.size), true, anisotropy),
        normal: prepare(dataTexture(img.normal, img.size), false, anisotropy),
        roughness: prepare(dataTexture(img.roughness, img.size), false, anisotropy),
        emissive: img.emissive ? prepare(dataTexture(img.emissive, img.size), true, anisotropy) : null,
        metres: spec.metres,
        tinted: spec.tinted,
        source: 'procedural',
      });
    }
    return lib;
  }

  get(key: TextureSetKey | undefined): TextureSet | undefined {
    return key ? this.sets.get(key) : undefined;
  }

  summary(): string {
    const by = (s: string): number => this.report.filter((r) => r.source === s).length;
    return `${by('file')} from files, ${by('procedural')} generated, ${by('flat')} flat`;
  }
}
