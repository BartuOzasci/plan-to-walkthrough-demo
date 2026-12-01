/**
 * Openable furniture doors (wardrobes, fridge): a pivot that swings about +Y, toggled with E.
 */
import * as THREE from 'three';

/** Anything the player can open / close with E besides room doors. */
export interface Openable {
  readonly label: string;
  readonly isOpen: boolean;
  toggle(): void;
  update(dt: number): void;
  /** True while it moves (the shadow map must be refreshed). */
  readonly moving: boolean;
  /** Meshes hit-tested by the interaction ray. */
  readonly pickables: THREE.Object3D[];
  /** World-space centre (for proximity checks). */
  centre(target?: THREE.Vector3): THREE.Vector3;
}

export class Hinged implements Openable {
  /** Positioned at the hinge with the item's orientation. */
  readonly holder = new THREE.Group();
  /** Rotates about +Y; carries the door meshes. */
  readonly pivot = new THREE.Group();
  readonly pickables: THREE.Object3D[] = [];
  private progress = 0;
  private target = 0;

  constructor(
    readonly label: string,
    private readonly angle: number,
    private readonly duration = 0.6,
  ) {
    this.holder.add(this.pivot);
  }

  /** True while the door swings. */
  get moving(): boolean {
    return this.progress !== this.target;
  }

  get isOpen(): boolean {
    return this.target > 0.5;
  }

  toggle(): void {
    this.target = this.target > 0.5 ? 0 : 1;
  }

  update(dt: number): void {
    if (this.progress === this.target) return;
    const step = dt / this.duration;
    this.progress = this.target > this.progress ? Math.min(this.target, this.progress + step) : Math.max(this.target, this.progress - step);
    const e = this.progress * this.progress * (3 - 2 * this.progress);
    this.pivot.rotation.y = this.angle * e;
  }

  centre(target = new THREE.Vector3()): THREE.Vector3 {
    const box = new THREE.Box3();
    for (const m of this.pickables) box.expandByObject(m);
    return box.getCenter(target);
  }
}
