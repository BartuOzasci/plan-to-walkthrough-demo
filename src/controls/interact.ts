/**
 * "E" interaction: the door leaf or furniture door (wardrobe, fridge) under the crosshair —
 * not hidden behind a wall — or the nearest doorway in front of the player when no leaf is in
 * view (e.g. an open room door).
 */
import * as THREE from 'three';
import type { Openable } from '../build/furniture/hinged';
import type { Door } from '../build/openings';
import { CONFIG } from '../config';
import type { CollisionWorld } from './collision';

/** What E acts on. */
export interface Toggleable {
  readonly label: string;
  readonly isOpen: boolean;
  toggle(): void;
}

const _ray = new THREE.Ray();
const _dir = new THREE.Vector3();
const _to = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();

export class Interactor {
  target: Toggleable | null = null;
  private readonly pickables: THREE.Object3D[];
  private readonly owner = new Map<THREE.Object3D, Openable>();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly doors: Door[],
    private readonly world: CollisionWorld,
    openables: Openable[] = [],
  ) {
    this.pickables = openables.flatMap((o) => {
      for (const m of o.pickables) this.owner.set(m, o);
      return o.pickables;
    });
  }

  /** Re-evaluate the target for this frame. */
  update(feet: THREE.Vector3): Toggleable | null {
    const I = CONFIG.interact;
    this.camera.getWorldDirection(_dir);
    _ray.set(this.camera.position, _dir);
    let best: { t: Toggleable; distance: number } | null = null;
    const hit = this.world.raycastDoors(_ray, I.maxDistance);
    if (hit) best = { t: hit.door, distance: hit.distance };
    if (this.pickables.length) {
      _raycaster.set(this.camera.position, _dir);
      _raycaster.far = I.maxDistance;
      const first = _raycaster.intersectObjects(this.pickables, false)[0];
      const o = first ? this.owner.get(first.object) : undefined;
      if (first && o && (!best || first.distance < best.distance)) best = { t: o, distance: first.distance };
    }
    if (best) {
      const wall = this.world.raycastStatic(_ray, best.distance + 0.05);
      if (wall === null || wall >= best.distance - 0.03) {
        this.target = best.t;
        return this.target;
      }
    }
    // Fallback: nearest doorway in front of the player.
    _dir.setY(0).normalize();
    const cosCone = Math.cos((I.proximityConeDeg * Math.PI) / 180);
    let near: Door | null = null;
    let nearD = Infinity;
    for (const d of this.doors) {
      _to.copy(d.centre()).sub(feet).setY(0);
      const dist = _to.length();
      if (dist > I.proximity || dist < 1e-6) continue;
      if (_to.divideScalar(dist).dot(_dir) < cosCone) continue;
      if (dist < nearD) {
        nearD = dist;
        near = d;
      }
    }
    this.target = near;
    return near;
  }

  /** Toggle the current target; returns it. */
  activate(): Toggleable | null {
    this.target?.toggle();
    return this.target;
  }

  prompt(): string | null {
    const t = this.target;
    if (!t) return null;
    return `${t.isOpen ? 'Close' : 'Open'} · ${t.label}`;
  }
}
