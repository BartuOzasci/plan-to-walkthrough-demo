/**
 * Material library: PBR definitions from config.MATERIALS with texture sets (colour, normal,
 * roughness) when available, flat colours otherwise.
 * - Architectural materials share one clipping plane for the dollhouse wall cut.
 * - Every lit material gets the room light masks (see lightmask.ts).
 * - Emissive fixtures (bulbs, shades, downlight lenses) get one material per light zone so a
 *   room's fixtures glow with its lights.
 */
import * as THREE from 'three';
import { CONFIG, MATERIALS, type MaterialDef, type MaterialKey } from '../config';
import { LightMasks } from './lightmask';
import type { TextureLibrary } from './textures';

type Std = THREE.MeshStandardMaterial;

export class MaterialLibrary {
  /** Keeps fragments with y ≤ constant. A huge constant disables the cut. */
  readonly cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e5);
  readonly masks = new LightMasks();
  private textures: TextureLibrary | null = null;
  private texturesOn = true;
  private exteriorBoost: number = CONFIG.lighting.environment.exteriorBoost;
  private readonly clipped = new Map<MaterialKey, Std>();
  private readonly unclipped = new Map<MaterialKey, Std>();
  /** Lamp materials per light zone ('' = no zone). */
  private readonly lamps = new Map<string, Std>();
  private readonly lampsByZone = new Map<string, { key: MaterialKey; material: Std }[]>();
  /** Every material created here, with its definition. */
  private readonly all = new Map<Std, MaterialKey>();

  static def(key: MaterialKey): MaterialDef {
    return MATERIALS[key];
  }

  /** Texture sets to use for materials created from now on (call before building). */
  setTextures(lib: TextureLibrary): void {
    this.textures = lib;
    for (const set of lib.sets.values()) {
      const r = 1 / set.metres;
      for (const t of [set.color, set.normal, set.roughness, set.emissive]) t?.repeat.set(r, r);
    }
    for (const [m, key] of this.all) this.applyTexture(m, key);
  }

  get texturesEnabled(): boolean {
    return this.texturesOn;
  }

  /** Switch between textured and flat-colour materials. */
  setTexturesEnabled(on: boolean): void {
    this.texturesOn = on;
    for (const [m, key] of this.all) this.applyTexture(m, key);
  }

  isTransmissive(key: MaterialKey): boolean {
    return (MaterialLibrary.def(key).transmission ?? 0) > 0;
  }

  isLamp(key: MaterialKey): boolean {
    return MaterialLibrary.def(key).lamp === true;
  }

  private applyTexture(m: Std, key: MaterialKey): void {
    const d = MaterialLibrary.def(key);
    const set = this.texturesOn ? this.textures?.get(d.texture) : undefined;
    const had = m.map !== null;
    if (set) {
      m.map = set.color;
      m.normalMap = set.normal;
      m.normalScale.setScalar(d.normalScale ?? 1);
      m.roughnessMap = set.roughness;
      m.color.set(set.tinted ? d.color : '#ffffff');
      // Roughness maps hold absolute values (optionally scaled per set).
      m.roughness = set.roughnessScale;
      if (set.emissive) m.emissiveMap = set.emissive;
    } else {
      m.map = null;
      m.normalMap = null;
      m.roughnessMap = null;
      m.emissiveMap = null;
      m.color.set(d.color);
      m.roughness = d.roughness;
    }
    if (had !== (m.map !== null)) m.needsUpdate = true;
  }

  private create(key: MaterialKey, clip: boolean): Std {
    const d = MaterialLibrary.def(key);
    const common = {
      color: new THREE.Color(d.color),
      roughness: d.roughness,
      metalness: d.metalness ?? 0,
      side: d.side === 'double' ? THREE.DoubleSide : THREE.FrontSide,
      clippingPlanes: clip ? [this.cutPlane] : null,
    };
    let m: Std;
    if ((d.transmission ?? 0) > 0 && CONFIG.performance.glass === 'transparent') {
      // Thin glass as a transparent reflective sheet: avoids the extra transmission render pass.
      m = new THREE.MeshPhysicalMaterial({
        ...common,
        transparent: true,
        opacity: d.glassOpacity ?? 0.15,
        depthWrite: false,
        ior: d.ior ?? 1.5,
        specularIntensity: 1,
      });
    } else if ((d.transmission ?? 0) > 0) {
      m = new THREE.MeshPhysicalMaterial({
        ...common,
        transmission: d.transmission,
        thickness: d.thickness ?? 0.01,
        ior: d.ior ?? 1.5,
        specularIntensity: 1,
      });
    } else {
      m = new THREE.MeshStandardMaterial(common);
    }
    // Shadows follow the cut too, so the dollhouse is lit like what is visible.
    m.clipShadows = clip;
    if (d.emissive) {
      m.emissive = new THREE.Color(d.emissive);
      m.emissiveIntensity = d.emissiveIntensity ?? 1;
    }
    if (d.opacity !== undefined && d.opacity < 1) {
      m.transparent = true;
      m.opacity = d.opacity;
    }
    m.envMapIntensity = d.exterior ? this.exteriorBoost : 1;
    m.name = key;
    this.all.set(m, key);
    this.applyTexture(m, key);
    this.masks.patch(m);
    return m;
  }

  /** Shared material instance for a key (clipped by the dollhouse cut unless `clip` is false). */
  get(key: MaterialKey, clip = true): Std {
    const cache = clip ? this.clipped : this.unclipped;
    let m = cache.get(key);
    if (!m) {
      m = this.create(key, clip);
      cache.set(key, m);
    }
    return m;
  }

  /**
   * Material for a part: lamp materials (bulbs, shades, downlight lenses) are separate per light
   * zone so they follow the zone's lights; everything else is shared.
   */
  forZone(key: MaterialKey, zone: string | null, clip = true): Std {
    if (!this.isLamp(key)) return this.get(key, clip);
    const z = zone ?? '';
    const id = `${key}|${z}|${clip}`;
    let m = this.lamps.get(id);
    if (!m) {
      m = this.create(key, clip);
      m.name = `${key}@${z || 'none'}`;
      this.lamps.set(id, m);
      const list = this.lampsByZone.get(z) ?? [];
      list.push({ key, material: m });
      this.lampsByZone.set(z, list);
    }
    return m;
  }

  /** Lamp materials of one light zone. */
  lampMaterials(zone: string): { key: MaterialKey; material: Std }[] {
    return this.lampsByZone.get(zone) ?? [];
  }

  /** Zones that have lamp materials. */
  lampZones(): string[] {
    return [...this.lampsByZone.keys()];
  }

  /** Materials made elsewhere (art canvases, GLTF models): apply the light masks. */
  register(m: THREE.Material): void {
    if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshPhongMaterial) this.masks.patch(m);
  }

  /** Sky reflection strength of outdoor materials relative to the interior. */
  setExteriorBoost(boost: number): void {
    this.exteriorBoost = boost;
    for (const [m, key] of this.all) if (MaterialLibrary.def(key).exterior) m.envMapIntensity = boost;
  }

  /** Dollhouse cut height in metres, or null for full height. */
  setCut(height: number | null): void {
    this.cutPlane.constant = height ?? 1e5;
  }

  dispose(): void {
    for (const m of this.all.keys()) m.dispose();
    this.clipped.clear();
    this.unclipped.clear();
    this.lamps.clear();
    this.all.clear();
  }
}
