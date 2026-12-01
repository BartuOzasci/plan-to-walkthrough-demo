/**
 * Orbit "dollhouse" view around the apartment. Its last pose is remembered between visits.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONFIG } from '../config';
import type { PlanModel } from '../plan/model';

const DEG = Math.PI / 180;

export interface OrbitPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export class OrbitView {
  readonly controls: OrbitControls;
  readonly home: OrbitPose;
  private saved: OrbitPose | null = null;
  private flight: { from: OrbitPose; to: OrbitPose; t: number } | null = null;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    plan: PlanModel,
  ) {
    const b = plan.bounds;
    // Plan centre (balcony included) → world target slightly above the floor.
    const y0 = plan.balcony ? Math.min(b.y0, ...plan.balcony.slab.outer.map((p) => p.y)) : b.y0;
    const target = new THREE.Vector3((b.x0 + b.x1) / 2, 0.6, -(y0 + b.y1) / 2);
    // Azimuth measured from south (+z in world) towards east (+x).
    const V = CONFIG.view;
    const az = V.orbitAzimuthDeg * DEG;
    const el = V.orbitElevationDeg * DEG;
    const position = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(V.orbitDistance).add(target);
    this.home = { position, target };

    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 70;
    this.controls.maxPolarAngle = 88 * DEG;
    this.setPose(this.home);
  }

  setPose(p: OrbitPose): void {
    this.camera.position.copy(p.position);
    this.controls.target.copy(p.target);
    this.camera.lookAt(p.target);
    this.controls.update();
  }

  /** Remember the current view (called when leaving the dollhouse). */
  save(): void {
    this.saved = { position: this.camera.position.clone(), target: this.controls.target.clone() };
  }

  /** The pose to come back to: the last remembered one, or the start view. */
  pose(): OrbitPose {
    const p = this.saved ?? this.home;
    return { position: p.position.clone(), target: p.target.clone() };
  }

  /** Fly back to the start view. */
  reset(): void {
    this.flight = { from: { position: this.camera.position.clone(), target: this.controls.target.clone() }, to: this.home, t: 0 };
  }

  get enabled(): boolean {
    return this.controls.enabled;
  }
  set enabled(on: boolean) {
    this.controls.enabled = on;
  }

  update(dt: number): void {
    if (!this.controls.enabled) return;
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / 0.9);
      const e = f.t * f.t * (3 - 2 * f.t);
      this.camera.position.lerpVectors(f.from.position, f.to.position, e);
      this.controls.target.lerpVectors(f.from.target, f.to.target, e);
      if (f.t >= 1) this.flight = null;
    }
    this.controls.update(dt);
  }
}
