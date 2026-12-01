/**
 * View modes and their transitions:
 *
 *   intro ──click──▶ walk ──Esc──▶ paused ──click──▶ walk
 *   intro / walk / paused ──O──▶ dollhouse ──O──▶ walk
 *
 * Flights between first person and the dollhouse animate the camera position (along an arc
 * that rises before leaving / descends before landing), orientation, FOV and the wall cut, so
 * the walls sink while the camera rises and grow back as it lands at eye height.
 */
import * as THREE from 'three';
import type { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import type { Building } from '../build/building';
import { CONFIG, type LookMode } from '../config';
import { fmt } from '../plan/geom';
import { type PlanModel, roomAt } from '../plan/model';
import type { Hud } from '../ui/hud';
import type { StartScreen } from '../ui/start';
import type { ValidationPanel } from '../ui/validation';
import type { Interactor } from './interact';
import type { OrbitView } from './orbit';
import type { Player, PlayerMarker } from './player';
import type { TeleportSpot } from './teleport';

export type Mode = 'intro' | 'walk' | 'paused' | 'dollhouse';

export interface ModeContext {
  camera: THREE.PerspectiveCamera;
  dom: HTMLElement;
  pointer: PointerLockControls;
  orbit: OrbitView;
  building: Building;
  plan: PlanModel;
  player: Player;
  marker: PlayerMarker;
  interactor: Interactor;
  hud: Hud;
  start: StartScreen;
  validation: ValidationPanel;
  gui: { show(): void; hide(): void };
  onModeChange?: (mode: Mode) => void;
  /** L: toggle the lights of the room the player stands in. */
  onToggleLights?: () => void;
  /** T / Shift+T: time of day ± 1 h. */
  onStepTime?: (hours: number) => void;
  /** 1–9: teleport to the room with this DXF label index. */
  onTeleport?: (index: number) => void;
  /** M: minimap corner → large → off. */
  onMap?: () => void;
}

interface Flight {
  fromPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  fromFov: number;
  toPos: THREE.Vector3;
  toQuat: THREE.Quaternion;
  toFov: number;
  ctrl: THREE.Vector3;
  t: number;
  cut: { from: number; to: number; t0: number; t1: number } | null;
  done: () => void;
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const isTyping = (t: EventTarget | null): boolean => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyC', 'Space']);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _eye = new THREE.Vector3();

export class ModeController {
  mode: Mode = 'intro';
  private flight: Flight | null = null;
  /** First-person look orientation, kept while in the dollhouse. */
  private readonly look = new THREE.Quaternion();
  private hasLook = false;
  /** The cursor stays free (mouse / drag look, or pointer lock refused). */
  private freeLook = CONFIG.player.lookMode !== 'pointerlock';
  private drag: { id: number; x: number; y: number; moved: number } | null = null;
  /** Last cursor position over the view (for edge turning), null when outside. */
  private cursor: { x: number; y: number } | null = null;

  constructor(private readonly ctx: ModeContext) {
    const { pointer, dom } = ctx;
    pointer.addEventListener('lock', () => this.onLock());
    pointer.addEventListener('unlock', () => this.onUnlock());
    document.addEventListener('pointerlockerror', () => this.onLockError());
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
    window.addEventListener('blur', () => ctx.player.clearInput());
    dom.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    dom.addEventListener('pointermove', (e) => this.onPointerMove(e));
    dom.addEventListener('pointerup', (e) => this.onPointerUp(e));
    dom.addEventListener('pointerleave', () => (this.cursor = null));
    dom.addEventListener('click', () => this.onClick());
    ctx.building.setDollhouse(true);
    this.applyLookClass();
    ctx.orbit.enabled = false;
    ctx.hud.setMode('hidden');
    ctx.gui.hide();
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  // ---- transitions ---------------------------------------------------------------------------

  /** Enter first person. Call from a user gesture (pointer lock needs one). */
  walk(): void {
    const { ctx } = this;
    const from = this.mode;
    if (from === 'walk') return;
    ctx.start.hide();
    ctx.validation.toggle(false);
    ctx.player.clearInput();
    this.setMode('walk');
    this.requestLock();
    if (from === 'paused') return;
    // From the dollhouse / intro: fly down to the player's eyes while the walls grow back.
    if (from === 'dollhouse') ctx.orbit.save();
    ctx.orbit.enabled = false;
    const toQuat = this.hasLook ? this.look.clone() : ctx.player.spawnLook();
    ctx.player.eye(_eye);
    const C = CONFIG.view;
    this.startFlight(_eye.clone(), toQuat, C.fovFirstPerson, 'descend', { from: ctx.building.cut, to: CONFIG.heights.ceiling, t0: 0.55, t1: 0.97 }, () => {
      ctx.building.previewCut(null);
      ctx.building.setDollhouse(false);
      ctx.camera.quaternion.copy(toQuat);
    });
  }

  /** Enter the orbit dollhouse view. */
  dollhouse(): void {
    const { ctx } = this;
    const from = this.mode;
    if (from === 'dollhouse') return;
    ctx.start.hide();
    ctx.player.clearInput();
    this.setMode('dollhouse');
    if (document.pointerLockElement) document.exitPointerLock();
    this.drag = null;
    if (from === 'intro') {
      ctx.orbit.enabled = true;
      return;
    }
    // Keep yaw + pitch only (a look saved mid-flight may carry some roll).
    _euler.setFromQuaternion(ctx.camera.quaternion, 'YXZ');
    _euler.z = 0;
    this.look.setFromEuler(_euler);
    this.hasLook = true;
    const pose = ctx.orbit.pose();
    const toQuat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pose.position, pose.target, new THREE.Vector3(0, 1, 0)));
    ctx.building.setDollhouse(true);
    ctx.building.previewCut(CONFIG.heights.ceiling);
    this.startFlight(pose.position, toQuat, CONFIG.view.fov, 'rise', { from: CONFIG.heights.ceiling, to: ctx.building.cut, t0: 0.02, t1: 0.55 }, () => {
      ctx.building.previewCut(null);
      ctx.orbit.setPose(pose);
      ctx.orbit.enabled = true;
    });
  }

  /**
   * Teleport: in first person a quick fade, from the other views a flight down into the room.
   */
  teleport(spot: TeleportSpot): void {
    const { ctx } = this;
    if (this.flight) return;
    const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-spot.facing.x, -spot.facing.z), 0, 'YXZ'));
    if (this.mode === 'walk') {
      const fade = this.fadeElement();
      fade.classList.add('on');
      window.setTimeout(() => {
        ctx.player.teleport(spot.position);
        ctx.camera.quaternion.copy(look);
        fade.classList.remove('on');
      }, CONFIG.teleport.fadeSeconds * 500);
      return;
    }
    ctx.player.teleport(spot.position);
    this.look.copy(look);
    this.hasLook = true;
    if (this.mode === 'paused') ctx.camera.quaternion.copy(look);
    this.walk();
  }

  private fade: HTMLElement | null = null;
  private fadeElement(): HTMLElement {
    if (!this.fade) {
      this.fade = document.createElement('div');
      this.fade.className = 'fade-flash';
      this.fade.style.transitionDuration = `${CONFIG.teleport.fadeSeconds / 2}s`;
      document.body.appendChild(this.fade);
    }
    return this.fade;
  }

  /** Back to the spawn point, facing the hall. */
  respawn(): void {
    const { player } = this.ctx;
    player.respawn(this.mode === 'walk' && !this.flight);
    this.look.copy(player.spawnLook());
    this.hasLook = true;
  }

  /** Pause first person (Esc). */
  pause(): void {
    if (this.mode !== 'walk') return;
    if (document.pointerLockElement) document.exitPointerLock();
    else this.toPaused();
  }

  private toPaused(note?: string): void {
    this.setMode('paused');
    this.ctx.player.clearInput();
    this.drag = null;
    this.ctx.start.show('paused', note);
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    const { ctx } = this;
    ctx.hud.setMode(mode === 'walk' ? 'walk' : mode === 'dollhouse' ? 'dollhouse' : 'hidden');
    ctx.marker.group.visible = mode === 'dollhouse';
    if (mode === 'dollhouse' || mode === 'paused') ctx.gui.show();
    else ctx.gui.hide();
    this.applyLookClass();
    ctx.onModeChange?.(mode);
  }

  private startFlight(toPos: THREE.Vector3, toQuat: THREE.Quaternion, toFov: number, arc: 'rise' | 'descend', cut: Flight['cut'], done: () => void): void {
    const cam = this.ctx.camera;
    const fromPos = cam.position.clone();
    const top = Math.max(fromPos.y, toPos.y);
    const ctrl = arc === 'rise' ? new THREE.Vector3(fromPos.x, top, fromPos.z) : new THREE.Vector3(toPos.x, top, toPos.z);
    this.flight = { fromPos, fromQuat: cam.quaternion.clone(), fromFov: cam.fov, toPos, toQuat, toFov, ctrl, t: 0, cut, done };
  }

  // ---- pointer lock ----------------------------------------------------------------------------

  /**
   * 'pointerlock' always captures the mouse. 'mouse' captures it too when the browser allows it
   * (the cursor disappears and turning has no edge limit); otherwise the hidden cursor's
   * movement turns the view. 'drag' never captures.
   */
  private requestLock(): void {
    const m = CONFIG.player.lookMode;
    if (m === 'drag') {
      this.freeLook = true;
      return;
    }
    if (m === 'mouse') this.freeLook = true;
    try {
      const r = this.ctx.dom.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => this.onLockError());
    } catch {
      this.onLockError();
    }
  }

  private onLock(): void {
    this.freeLook = false;
  }

  private onUnlock(): void {
    if (this.mode === 'walk' && !this.freeLook) this.toPaused();
  }

  private onLockError(): void {
    if (this.mode !== 'walk') return;
    this.freeLook = true;
    // 'mouse' look works without the capture; only say something when it was asked for.
    if (CONFIG.player.lookMode === 'pointerlock') this.ctx.hud.toast('Mouse capture unavailable — move the mouse to look');
  }

  /** Switch how the mouse turns the view (settings panel). */
  setLookMode(mode: LookMode): void {
    CONFIG.player.lookMode = mode;
    this.freeLook = mode !== 'pointerlock';
    if (mode !== 'pointerlock' && document.pointerLockElement) document.exitPointerLock();
    this.applyLookClass();
  }

  private applyLookClass(): void {
    const m = CONFIG.player.lookMode;
    // First person aims with the centre dot: no cursor on the view (except while dragging-to-look).
    this.ctx.dom.classList.toggle('hide-cursor', this.mode === 'walk' && m !== 'drag');
    this.ctx.dom.classList.toggle('drag-look', m === 'drag');
    this.ctx.dom.classList.toggle('mouse-look', m === 'mouse');
  }

  /** Turn the first-person view by a mouse movement (pixels). */
  private turn(dx: number, dy: number, k: number): void {
    const cam = this.ctx.camera;
    _euler.setFromQuaternion(cam.quaternion);
    _euler.y -= dx * k;
    _euler.x = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, _euler.x - dy * k));
    cam.quaternion.setFromEuler(_euler);
  }

  /** 'mouse' look: keep turning while the cursor rests near the left / right edge. */
  private edgeTurn(dt: number): void {
    const c = this.cursor;
    if (!c || CONFIG.player.lookMode !== 'mouse' || this.mode !== 'walk' || this.flight || document.pointerLockElement) return;
    const P = CONFIG.player;
    const w = this.ctx.dom.clientWidth || window.innerWidth;
    const zone = Math.max(1, w * P.edgeTurnZone);
    const left = (zone - c.x) / zone;
    const right = (c.x - (w - zone)) / zone;
    const depth = Math.max(left, right);
    if (depth <= 0) return;
    const dir = left > right ? 1 : -1;
    _euler.setFromQuaternion(this.ctx.camera.quaternion);
    _euler.y += dir * P.edgeTurnSpeed * Math.min(1, depth) * dt * this.ctx.pointer.pointerSpeed;
    this.ctx.camera.quaternion.setFromEuler(_euler);
  }

  // ---- mouse / drag look -------------------------------------------------------------------------

  private onPointerDown(e: PointerEvent): void {
    if (this.mode !== 'walk' || CONFIG.player.lookMode !== 'drag' || e.button !== 0) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    this.ctx.dom.setPointerCapture(e.pointerId);
    this.ctx.dom.classList.add('dragging');
  }
  private onPointerMove(e: PointerEvent): void {
    const rect = this.ctx.dom.getBoundingClientRect();
    this.cursor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    // 'mouse' look: every movement turns the view, no button needed (pointer lock handles its own).
    if (CONFIG.player.lookMode === 'mouse' && this.mode === 'walk' && !this.flight && !document.pointerLockElement && e.pointerType === 'mouse') {
      this.turn(e.movementX, e.movementY, CONFIG.player.mouseLookSensitivity * this.ctx.pointer.pointerSpeed);
      return;
    }
    const d = this.drag;
    if (!d || d.id !== e.pointerId || this.flight) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    d.moved += Math.abs(dx) + Math.abs(dy);
    this.turn(dx, dy, CONFIG.player.dragSensitivity * this.ctx.pointer.pointerSpeed);
  }
  private onPointerUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    this.ctx.dom.classList.remove('dragging');
  }

  private onClick(): void {
    // A click (re)captures the mouse in 'pointerlock' and 'mouse' look; it never turns the view.
    if (this.mode === 'walk' && CONFIG.player.lookMode !== 'drag' && !document.pointerLockElement) this.requestLock();
  }

  // ---- keyboard ---------------------------------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    if (isTyping(e.target)) return;
    const { ctx } = this;
    const p = ctx.player;
    const walking = this.mode === 'walk';
    if (walking && MOVE_KEYS.has(e.code)) e.preventDefault();
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        if (walking) p.input.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        if (walking) p.input.back = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        if (walking) p.input.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        if (walking) p.input.right = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        if (walking) p.input.run = true;
        break;
      case 'Space':
        if (!walking) break;
        if (p.fly) p.input.up = true;
        else if (!e.repeat) p.requestJump();
        break;
      case 'KeyC':
        if (walking) p.input.down = true;
        break;
      case 'KeyE':
        if (walking && !e.repeat && !this.flight) ctx.interactor.activate();
        break;
      case 'KeyF':
        if (walking && !e.repeat) p.setFly(!p.fly);
        break;
      case 'KeyO':
        if (e.repeat) break;
        if (this.mode === 'dollhouse') this.walk();
        else this.dollhouse();
        break;
      case 'KeyL':
        if (walking && !e.repeat) ctx.onToggleLights?.();
        break;
      case 'KeyT':
        if (this.mode === 'walk' || this.mode === 'dollhouse') ctx.onStepTime?.(e.shiftKey ? -1 : 1);
        break;
      case 'KeyM':
        if (!e.repeat) ctx.onMap?.();
        break;
      case 'KeyV':
        if (e.repeat) break;
        if (walking) {
          this.pause();
          ctx.validation.toggle(true);
        } else ctx.validation.toggle();
        break;
      case 'KeyR':
        if (this.mode === 'dollhouse' && !e.repeat) ctx.orbit.reset();
        break;
      case 'Escape':
        // With real pointer lock the browser handles Esc (→ unlock → pause).
        if (walking && this.freeLook) this.pause();
        break;
      default: {
        const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
        // Works from every view (from the start screen it walks straight into that room).
        if (digit && !e.repeat) ctx.onTeleport?.(Number(digit[1]));
        break;
      }
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    const i = this.ctx.player.input;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        i.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        i.back = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        i.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        i.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        i.run = false;
        break;
      case 'Space':
        i.up = false;
        break;
      case 'KeyC':
        i.down = false;
        break;
      default:
        break;
    }
  }

  // ---- per frame --------------------------------------------------------------------------------

  update(dt: number): void {
    const { ctx } = this;
    const cam = ctx.camera;
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / CONFIG.view.transitionSeconds);
      const e = smooth(f.t);
      const a = (1 - e) * (1 - e);
      const b = 2 * (1 - e) * e;
      const c = e * e;
      cam.position.set(a * f.fromPos.x + b * f.ctrl.x + c * f.toPos.x, a * f.fromPos.y + b * f.ctrl.y + c * f.toPos.y, a * f.fromPos.z + b * f.ctrl.z + c * f.toPos.z);
      cam.quaternion.slerpQuaternions(f.fromQuat, f.toQuat, e);
      cam.fov = f.fromFov + (f.toFov - f.fromFov) * e;
      cam.updateProjectionMatrix();
      if (f.cut) ctx.building.previewCut(f.cut.from + (f.cut.to - f.cut.from) * smooth((f.t - f.cut.t0) / (f.cut.t1 - f.cut.t0)));
      if (f.t >= 1) {
        this.flight = null;
        f.done();
      }
    } else if (this.mode === 'walk') {
      this.edgeTurn(dt);
      ctx.player.update(dt);
      cam.position.copy(ctx.player.eye(_eye));
    }

    if (this.mode === 'walk' && !this.flight) {
      const target = ctx.interactor.update(ctx.player.position);
      ctx.hud.setPrompt(target ? ctx.interactor.prompt() : null);
      const room = roomAt(ctx.plan, { x: ctx.player.position.x, y: -ctx.player.position.z });
      if (room) ctx.hud.setRoom(room.name, room.areaTextRaw ?? `${fmt(room.area)} m²`);
      const p = ctx.player;
      const moving = p.speed > 0.1;
      const state = p.fly ? 'Fly · noclip' : !p.onGround ? 'Airborne' : moving ? (p.input.run ? 'Run' : 'Walk') : 'Standing';
      ctx.hud.setStatus(
        `${state} · ${p.speed.toFixed(1)} m/s${p.headBob ? '' : ' · head-bob off'}${this.freeLook ? (CONFIG.player.lookMode === 'drag' ? ' · drag to look' : ' · move the mouse to look') : ''}`,
      );
    } else ctx.hud.setPrompt(null);

    ctx.marker.update(ctx.player.position, this.mode === 'walk' ? cam.quaternion : this.look);
  }
}
