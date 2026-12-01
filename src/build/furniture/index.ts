/**
 * Furniture assembly: runs the factory of every placement, merges static parts per material,
 * instances repeated pieces (chairs, stools), creates openable doors and box colliders, and
 * hooks up optional GLTF replacements.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MaterialKey } from '../../config';
import type { FurnitureType, ItemFrame, LightAnchor, Placement } from '../../plan/furniture';
import { type PlanModel, zoneAt } from '../../plan/model';
import { MaterialLibrary } from '../materials';
import { GeoBucket, mergeChildren, world } from '../meshkit';
import { bathtub, coatRack, shoeCabinet, towelRail, vanity, wc } from './bathroom';
import { bed, desk, deskChair, nightstand, wardrobe } from './bedroom';
import { art, balconyChair, balconyTable, curtain, plant, planter } from './decor';
import { Hinged, type Openable } from './hinged';
import { barStool, counter, fridge, island } from './kitchen';
import { coffeeTable, diningChair, diningTable, floorLamp, pendant, rug, sofa, tvUnit } from './living';
import { modelFor, swapInModel } from './models';
import { Kit, type Part } from './parts';

type Factory = (p: Placement, k: Kit, materials: MaterialLibrary) => void;

const FACTORIES: Record<FurnitureType, Factory> = {
  sofa,
  coffeeTable,
  tvUnit,
  diningTable,
  diningChair,
  counter,
  island,
  barStool,
  fridge,
  bed,
  nightstand,
  wardrobe,
  desk,
  deskChair,
  bathtub,
  wc,
  vanity,
  shoeCabinet,
  coatRack,
  rug,
  floorLamp,
  pendant,
  plant,
  curtain,
  art,
  towelRail,
  balconyTable,
  balconyChair,
  planter,
};

/** Repeated pieces drawn with InstancedMesh. */
const INSTANCED = new Set<FurnitureType>(['diningChair', 'barStool', 'balconyChair']);

export interface FurnitureBuild {
  group: THREE.Group;
  /** World-space collider boxes (rugs, curtains, art, pendants excluded). */
  colliders: THREE.BufferGeometry[];
  openables: Openable[];
  lights: LightAnchor[];
  stats: { items: number; meshes: number; instanced: number; parts: number };
}

/**
 * Footprint for a GLTF model. An L-shaped sofa is two modules; as two separate sofa models the
 * corner square belongs to one of them only: the module with the 'corner' end gives it up, the
 * one with the 'open' end takes it (a classic L of two sofas instead of one pressed into the other).
 */
function modelFrame(p: Placement): ItemFrame {
  const ends = p.params.ends;
  if (p.type !== 'sofa' || !ends) return p.frame;
  const f = p.frame;
  let x0 = -f.w / 2;
  let x1 = f.w / 2;
  if (ends.minX === 'corner') x0 += f.d;
  if (ends.maxX === 'corner') x1 -= f.d;
  if (ends.minX === 'open') x0 -= f.d;
  if (ends.maxX === 'open') x1 += f.d;
  if (x1 - x0 < 0.6) return f;
  const mid = (x0 + x1) / 2;
  return { ...f, center: { x: f.center.x + f.xAxis.x * mid, y: f.center.y + f.xAxis.y * mid }, w: x1 - x0 };
}

/** Item transform: floor point of the footprint centre, local +Z turned to the plan front. */
export function itemMatrix(p: Placement): THREE.Matrix4 {
  const yaw = Math.atan2(p.frame.front.x, -p.frame.front.y);
  return new THREE.Matrix4().compose(world(p.frame.center, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Metric box-projected UVs for textured materials, per triangle in the item's local frame (so
 * wood grain and fabric weave follow the piece, not the world). Expects non-indexed geometry.
 */
function boxUV(geo: THREE.BufferGeometry, local: THREE.Matrix4): void {
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const proj = (p: THREE.Vector3, axis: number, i: number): void => {
    uv[i * 2] = axis === 1 ? p.x : axis === 0 ? p.z : p.x;
    uv[i * 2 + 1] = axis === 1 ? p.z : p.y;
  };
  for (let i = 0; i + 2 < pos.count; i += 3) {
    _a.fromBufferAttribute(pos, i).applyMatrix4(local);
    _b.fromBufferAttribute(pos, i + 1).applyMatrix4(local);
    _c.fromBufferAttribute(pos, i + 2).applyMatrix4(local);
    _n.subVectors(_c, _b).cross(_b.clone().sub(_a));
    const ax = Math.abs(_n.x);
    const ay = Math.abs(_n.y);
    const az = Math.abs(_n.z);
    const axis = ay >= ax && ay >= az ? 1 : ax >= az ? 0 : 2;
    proj(_a, axis, i);
    proj(_b, axis, i + 1);
    proj(_c, axis, i + 2);
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

/**
 * Non-indexed geometry with exactly position / normal / uv (mergeable). `uvFrame` (the part's
 * local matrix) switches on metric box-projected UVs.
 */
function normalized(g: THREE.BufferGeometry, m: THREE.Matrix4, uvFrame?: THREE.Matrix4): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g.clone();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', src.getAttribute('position'));
  if (src.getAttribute('normal')) out.setAttribute('normal', src.getAttribute('normal'));
  else {
    out.computeVertexNormals();
  }
  const uv = src.getAttribute('uv');
  out.setAttribute('uv', uv ?? new THREE.Float32BufferAttribute(new Float32Array(out.getAttribute('position').count * 2), 2));
  if (uvFrame) boxUV(out, uvFrame);
  out.applyMatrix4(m);
  return out;
}

/** Part geometry ready for a standalone mesh (metric UVs when the material is textured). */
function partGeometry(part: Part): THREE.BufferGeometry {
  return MaterialLibrary.def(part.mat).texture ? normalized(part.geo, new THREE.Matrix4(), part.matrix) : part.geo;
}

function meshOf(part: Part, materials: MaterialLibrary, zone: string | null): THREE.Mesh {
  const mesh = new THREE.Mesh(partGeometry(part), materials.forZone(part.mat, zone));
  mesh.applyMatrix4(part.matrix);
  mesh.castShadow = part.castShadow && !materials.isTransmissive(part.mat);
  mesh.receiveShadow = true;
  return mesh;
}

export function buildFurniture(plan: PlanModel, materials: MaterialLibrary): FurnitureBuild {
  const fp = plan.furniturePlan;
  const group = new THREE.Group();
  group.name = 'furniture';
  const buckets = new Map<string, { mat: MaterialKey; cast: boolean; zone: string | null; geos: THREE.BufferGeometry[] }>();
  const instanced = new Map<string, { kit: Kit; matrices: THREE.Matrix4[] }>();
  const openables: Openable[] = [];
  const colliders: THREE.BufferGeometry[] = [];
  let partCount = 0;

  for (const p of fp.placements) {
    const kit = new Kit();
    FACTORIES[p.type](p, kit, materials);
    const M = itemMatrix(p);
    partCount += kit.parts.length;
    const zone = zoneAt(plan, p.frame.center)?.zone.id ?? null;

    if (modelFor(p.type)) {
      // Standalone procedural placeholder, swapped for the GLTF once it loads.
      const holder = new THREE.Group();
      holder.name = `${p.id}-${p.type}`;
      holder.applyMatrix4(M);
      for (const part of kit.parts) holder.add(meshOf(part, materials, zone));
      group.add(holder);
      swapInModel(holder, p, materials, modelFrame(p));
    } else if (INSTANCED.has(p.type)) {
      const key = `${p.type}:${p.frame.w.toFixed(2)}:${p.frame.d.toFixed(2)}`;
      const entry = instanced.get(key) ?? { kit, matrices: [] };
      entry.matrices.push(M);
      instanced.set(key, entry);
    } else {
      for (const part of kit.parts) {
        const cast = part.castShadow && !materials.isTransmissive(part.mat);
        const lampZone = materials.isLamp(part.mat) ? zone : null;
        const key = `${part.mat}|${cast}|${lampZone ?? ''}`;
        const b = buckets.get(key) ?? { mat: part.mat, cast, zone: lampZone, geos: [] };
        const textured = MaterialLibrary.def(part.mat).texture !== undefined;
        b.geos.push(normalized(part.geo, new THREE.Matrix4().multiplyMatrices(M, part.matrix), textured ? part.matrix : undefined));
        buckets.set(key, b);
      }
    }

    for (const spec of kit.openables) {
      const h = new Hinged(spec.label, spec.angle);
      h.holder.applyMatrix4(new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().makeTranslation(spec.hinge)));
      for (const part of spec.parts) {
        const mesh = meshOf(part, materials, zone);
        h.pivot.add(mesh);
        h.pickables.push(mesh);
      }
      // One draw call per material per door; the merged meshes are what E hit-tests.
      const merged = mergeChildren(h.pivot);
      h.pickables.length = 0;
      h.pickables.push(...merged);
      group.add(h.holder);
      openables.push(h);
    }
    for (const obj of kit.custom) {
      obj.applyMatrix4(M);
      group.add(obj);
    }
    if (p.collide) {
      const b = new GeoBucket();
      const f = p.frame;
      b.obox(f.center, f.xAxis, f.front, [-f.w / 2, f.w / 2], [-f.d / 2, f.d / 2], [p.elevation, p.elevation + p.height]);
      colliders.push(b.toGeometry());
    }
  }

  let meshes = 0;
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, materials.forZone(b.mat, b.zone));
    mesh.name = `furniture:${b.mat}${b.zone ? `@${b.zone}` : ''}`;
    mesh.castShadow = b.cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    meshes++;
  }
  let instancedCount = 0;
  for (const [key, { kit, matrices }] of instanced) {
    for (const part of kit.parts) {
      const im = new THREE.InstancedMesh(partGeometry(part), materials.get(part.mat), matrices.length);
      im.name = `instanced:${key}:${part.mat}`;
      matrices.forEach((M, i) => {
        im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(M, part.matrix));
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = part.castShadow && !materials.isTransmissive(part.mat);
      im.receiveShadow = true;
      group.add(im);
      meshes++;
    }
    instancedCount += matrices.length;
  }

  return { group, colliders, openables, lights: fp.lights, stats: { items: fp.placements.length, meshes, instanced: instancedCount, parts: partCount } };
}
