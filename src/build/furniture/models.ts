/**
 * GLTF hook: CONFIG.furniture.models maps a furniture type to a .gltf/.glb (e.g. from Poly
 * Haven). Each placement of that type keeps its procedural version until the model has loaded;
 * the model is then fitted to the DXF footprint (or kept at its real size) and swapped in.
 * Procedural parts listed in `keep` (e.g. a bedside lamp) stay and are set on top of the model.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONFIG, type FurnitureModel } from '../../config';
import { type ItemFrame, type Placement, toLocal } from '../../plan/furniture';
import type { MaterialLibrary } from '../materials';

const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Object3D>>();

function load(url: string): Promise<THREE.Object3D> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((gltf) => gltf.scene);
    cache.set(url, p);
  }
  return p;
}

export function modelFor(type: string): FurnitureModel | undefined {
  return CONFIG.furniture.models[type];
}

let modelSwaps = 0;
/** Number of GLTF models swapped in so far (the shadow map refreshes when it changes). */
export function modelSwapCount(): number {
  return modelSwaps;
}

/** Replace the procedural placeholder inside `holder` once the model has loaded. */
export function swapInModel(holder: THREE.Group, p: Placement, materials: MaterialLibrary, frame: ItemFrame = p.frame): void {
  const spec = modelFor(p.type);
  if (!spec) return;
  const url = spec.url.startsWith('/') || /^https?:/.test(spec.url) ? spec.url : `${import.meta.env.BASE_URL}${spec.url}`;
  load(url)
    .then((scene) => {
      const obj = scene.clone(true);
      obj.rotation.y = THREE.MathUtils.degToRad(spec.rotationDeg ?? 0);
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const s =
        spec.fit === 'real' ? 1 : Math.min(frame.w / Math.max(size.x, 1e-6), frame.d / Math.max(size.z, 1e-6), spec.keepHeight ? p.height / Math.max(size.y, 1e-6) : Infinity);
      obj.scale.multiplyScalar(s);
      obj.updateMatrixWorld(true);
      const fitted = new THREE.Box3().setFromObject(obj);
      const c = fitted.getCenter(new THREE.Vector3());
      // Centred on the model footprint, which may differ from the placement's frame.
      const off = toLocal(p.frame, frame.center);
      obj.position.set(-c.x + off.x, p.elevation - fitted.min.y, -c.z + off.z);
      obj.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.castShadow = true;
        o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats as THREE.Material[]) {
          m.clippingPlanes = [materials.cutPlane];
          m.clipShadows = true;
          materials.register(m);
        }
      });
      // Kept procedural parts (by material name, e.g. "lampShade@zone") move onto the model's top.
      const keep = new Set<string>(spec.keep ?? []);
      const kept = holder.children.filter((c) => c instanceof THREE.Mesh && keep.has(String((c.material as THREE.Material).name).split('@')[0]));
      if (kept.length) {
        const keptBox = new THREE.Box3();
        for (const k of kept) keptBox.expandByObject(k);
        const lift = fitted.max.y - fitted.min.y + p.elevation - keptBox.min.y;
        for (const k of kept) k.position.y += lift;
      }
      holder.clear();
      modelSwaps++;
      holder.add(obj, ...kept);
      console.info(`[furniture] ${p.id} ${p.type}: model ${url} fitted to ${frame.w.toFixed(2)} × ${frame.d.toFixed(2)} m`);
    })
    .catch((err: unknown) =>
      console.warn(`[furniture] ${p.id} ${p.type}: could not load ${url} (${err instanceof Error ? err.message : String(err)}) — keeping the procedural model`),
    );
}
