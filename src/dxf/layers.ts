/**
 * DXF layer → semantic role. Exact names from CONFIG.dxf.layers win; otherwise the layer name
 * is split into words and matched against CONFIG.dxf.layerKeywords (in order), so common
 * conventions work without configuration: A-WALL / DUVAR → walls, A-DOOR / KAPI → doors,
 * A-GLAZ / WINDOW / PENCERE → windows, A-FURN / MOBILYA → furniture, …
 */
import { CONFIG } from '../config';

export type LayerRole = keyof typeof CONFIG.dxf.layers;

export interface LayerMatch {
  role: LayerRole;
  /** 'name': listed in CONFIG.dxf.layers; 'keyword': matched by a word of the layer name. */
  how: 'name' | 'keyword';
  keyword?: string;
}

const cache = new Map<string, LayerMatch | null>();
const up = (s: string): string => s.toLocaleUpperCase('tr-TR');

export function matchLayer(layer: string): LayerMatch | null {
  const key = up(layer);
  if (cache.has(key)) return cache.get(key) ?? null;
  let found: LayerMatch | null = null;
  for (const [role, names] of Object.entries(CONFIG.dxf.layers) as [LayerRole, string[]][]) {
    if (names.some((n) => up(n) === key)) {
      found = { role, how: 'name' };
      break;
    }
  }
  if (!found && CONFIG.dxf.autoDetectLayers) {
    const words = key.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    outer: for (const [role, keywords] of CONFIG.dxf.layerKeywords) {
      for (const k of keywords) {
        if (words.some((w) => w.startsWith(up(k)))) {
          found = { role, how: 'keyword', keyword: k };
          break outer;
        }
      }
    }
  }
  cache.set(key, found);
  return found;
}

export function layerRoleOf(layer: string): LayerRole | null {
  return matchLayer(layer)?.role ?? null;
}

export function isLayerRole(layer: string, role: LayerRole): boolean {
  return layerRoleOf(layer) === role;
}
