/**
 * First-person player: a capsule (feet at `position`) with smooth acceleration, gravity,
 * jumping, sliding collision against the CollisionWorld, fly / noclip and head-bob.
 * Looking around is done by PointerLockControls on the camera; this class only reads the
 * camera's orientation to know where "forward" is.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { CollisionWorld } from './collision';

const UP = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _wish = new THREE.Vector3();
const _before = new THREE.Vector3();
const _push = new THREE.Vector3();
const _n = new THREE.Vector3();
/** Downward probe for stepping onto low edges. */
const _ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));

export interface PlayerInput {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  /** Fly mode: Space. */
  up: boolean;
  /** Fly mode: C. */
  down: boolean;
}

export class Player {
  /** Feet position (world). */
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly input: PlayerInput = { forward: false, back: false, left: false, right: false, run: false, up: false, down: false };
  readonly segment = new THREE.Line3();
  onGround = false;
  fly = false;
  headBob = CONFIG.player.headBob;
  private jumpBuffer = 0;
  private bobPhase = 0;
  private bobWeight = 0;
  private readonly spawnPoint = new THREE.Vector3();
  private readonly spawnFacing = new THREE.Vector3(0, 0, -1);

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly world: CollisionWorld,
  ) {}

  /** Set (and remember) the spawn point; `facing` is a horizontal world direction. */
  setSpawn(position: THREE.Vector3, facing: THREE.Vector3): void {
    this.spawnPoint.copy(position);
    this.spawnFacing.copy(facing).setY(0).normalize();
  }

  /** Back to the spawn point; `applyLook` also turns the camera to the spawn direction. */
  respawn(applyLook = true): void {
    this.position.copy(this.spawnPoint);
    this.velocity.set(0, 0, 0);
    if (applyLook) this.camera.quaternion.copy(this.spawnLook());
    this.updateSegment();
  }

  /** Move the feet to `position` (teleport), stopping all motion. */
  teleport(position: THREE.Vector3): void {
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.updateSegment();
  }

  /** Camera orientation the player would look with right after a respawn. */
  spawnLook(): THREE.Quaternion {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-this.spawnFacing.x, -this.spawnFacing.z), 0, 'YXZ'));
  }

  requestJump(): void {
    this.jumpBuffer = 0.15;
  }

  clearInput(): void {
    for (const k of Object.keys(this.input) as (keyof PlayerInput)[]) this.input[k] = false;
    this.jumpBuffer = 0;
  }

  /** Horizontal speed (m/s). */
  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Eye position including head-bob. */
  eye(target = new THREE.Vector3()): THREE.Vector3 {
    const P = CONFIG.player;
    const w = this.headBob && !this.fly ? this.bobWeight : 0;
    const bobY = P.bobAmplitude * w * Math.sin(2 * this.bobPhase);
    const bobX = P.bobLateral * w * Math.sin(this.bobPhase);
    this.camera.getWorldDirection(_fwd).setY(0).normalize();
    _right.crossVectors(_fwd, UP).normalize();
    return target
      .copy(this.position)
      .addScaledVector(UP, P.eyeHeight + bobY)
      .addScaledVector(_right, bobX);
  }

  private updateSegment(): void {
    const { radius, height } = CONFIG.player;
    this.segment.start.set(this.position.x, this.position.y + radius, this.position.z);
    this.segment.end.set(this.position.x, this.position.y + height - radius, this.position.z);
  }

  /** Capsule segment at the current position. */
  capsule(): THREE.Line3 {
    this.updateSegment();
    return this.segment;
  }

  update(dt: number): void {
    const P = CONFIG.player;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (this.fly) {
      this.updateFly(dt);
      return;
    }
    this.camera.getWorldDirection(_fwd).setY(0).normalize();
    _right.crossVectors(_fwd, UP).normalize();
    const i = this.input;
    _wish
      .set(0, 0, 0)
      .addScaledVector(_fwd, Number(i.forward) - Number(i.back))
      .addScaledVector(_right, Number(i.right) - Number(i.left));
    const moving = _wish.lengthSq() > 0;
    if (moving) _wish.normalize();
    const target = i.run ? P.runSpeed : P.walkSpeed;

    const steps = Math.min(P.maxSubsteps, Math.max(1, Math.ceil(dt * P.substepRate)));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      const rate = (moving ? P.acceleration : P.deceleration) * (this.onGround ? 1 : P.airControl);
      const k = 1 - Math.exp(-rate * h);
      this.velocity.x += (_wish.x * target - this.velocity.x) * k;
      this.velocity.z += (_wish.z * target - this.velocity.z) * k;
      if (this.onGround && this.jumpBuffer > 0) {
        this.velocity.y = P.jumpSpeed;
        this.onGround = false;
        this.jumpBuffer = 0;
      }
      this.velocity.y -= P.gravity * h;
      this.position.addScaledVector(this.velocity, h);
      this.collide();
    }

    // Head-bob follows the distance walked; its weight eases in and out with the speed.
    const hs = this.speed;
    const walking = this.onGround && hs > 0.15;
    const goal = walking ? Math.min(1.3, hs / P.walkSpeed) : 0;
    this.bobWeight += (goal - this.bobWeight) * (1 - Math.exp(-8 * dt));
    if (walking) this.bobPhase += ((hs * dt) / P.strideLength) * Math.PI;

    if (this.position.y < -(CONFIG.heights.floorElevation + P.fallLimit)) this.respawn();
  }

  private collide(): void {
    const P = CONFIG.player;
    const r = P.radius;
    // On the ground, low edges (door sill rails, thresholds, rug edges) are stepped over: the
    // capsule's bottom is raised by the step height for the push-out, then the feet snap to the
    // floor found below.
    const stepping = this.onGround && P.stepHeight > 0 && this.velocity.y <= 0.01;
    this.updateSegment();
    if (stepping) this.segment.start.y += P.stepHeight;
    _before.copy(this.segment.start);
    const c = this.world.resolveCapsule(this.segment, r);
    _push.subVectors(this.segment.start, _before);
    this.position.add(_push);
    if (stepping) {
      _ray.origin.set(this.position.x, this.position.y + P.stepHeight + 0.05, this.position.z);
      const d = this.world.raycastStatic(_ray, 2 * P.stepHeight + 0.1);
      const floor = d === null ? null : _ray.origin.y - d;
      if (floor !== null && floor <= this.position.y + P.stepHeight && floor >= this.position.y - P.stepHeight) {
        this.position.y = floor;
        this.onGround = true;
        this.velocity.y = 0;
      } else this.onGround = false;
    } else {
      // Floors push up; walls push sideways; ceilings push down.
      this.onGround = c.maxUp > 0.55;
    }
    if (this.onGround && this.velocity.y < 0) this.velocity.y = 0;
    if (c.minUp < -0.55 && this.velocity.y > 0) this.velocity.y = 0;
    // Slide: drop the horizontal velocity component that points into the obstacle.
    _n.set(_push.x, 0, _push.z);
    if (_n.lengthSq() > 1e-12) {
      _n.normalize();
      const vn = this.velocity.x * _n.x + this.velocity.z * _n.z;
      if (vn < 0) {
        this.velocity.x -= _n.x * vn;
        this.velocity.z -= _n.z * vn;
      }
    }
  }

  private updateFly(dt: number): void {
    const P = CONFIG.player;
    const i = this.input;
    this.camera.getWorldDirection(_fwd);
    _right.crossVectors(_fwd, UP).normalize();
    _wish
      .set(0, 0, 0)
      .addScaledVector(_fwd, Number(i.forward) - Number(i.back))
      .addScaledVector(_right, Number(i.right) - Number(i.left))
      .addScaledVector(UP, Number(i.up) - Number(i.down));
    if (_wish.lengthSq() > 0) _wish.normalize().multiplyScalar(i.run ? P.flyFastSpeed : P.flySpeed);
    const k = 1 - Math.exp(-P.acceleration * dt);
    this.velocity.lerp(_wish, k);
    this.position.addScaledVector(this.velocity, dt);
    this.onGround = false;
    this.bobWeight = 0;
  }

  setFly(on: boolean): void {
    this.fly = on;
    this.velocity.set(0, 0, 0);
  }
}

/** "You are here" marker shown in the dollhouse view (never clipped by the wall cut). */
export class PlayerMarker {
  readonly group = new THREE.Group();

  constructor() {
    const P = CONFIG.player;
    const mat = new THREE.MeshStandardMaterial({ color: '#ff7a1a', emissive: '#ff5a00', emissiveIntensity: 0.35, roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(P.radius * 0.75, P.radius * 0.75, P.eyeHeight, 24), mat);
    body.position.y = P.eyeHeight / 2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 20), mat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(0, P.eyeHeight, -0.32);
    const ring = new THREE.Mesh(new THREE.RingGeometry(P.radius, P.radius + 0.06, 40), new THREE.MeshBasicMaterial({ color: '#ff7a1a', side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.group.add(body, cone, ring);
    this.group.name = 'player-marker';
    this.group.visible = false;
  }

  update(position: THREE.Vector3, look: THREE.Quaternion): void {
    this.group.position.copy(position);
    const e = new THREE.Euler().setFromQuaternion(look, 'YXZ');
    this.group.rotation.set(0, e.y, 0);
  }
}
