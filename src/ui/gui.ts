/**
 * lil-gui settings panel. Shown in the dollhouse and on the pause screen.
 */
import GUI from 'lil-gui';
import type { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import type { Building } from '../build/building';
import type { Lighting } from '../build/lights';
import type { MaterialLibrary } from '../build/materials';
import { CONFIG, type LookMode } from '../config';
import type { OrbitView } from '../controls/orbit';
import type { Player } from '../controls/player';
import { layerRoleOf } from '../dxf/layers';
import type { AdaptiveResolution } from '../render/adaptive';
import type { PostProcessing } from '../render/post';
import type { ValidationPanel } from './validation';

export interface GuiContext {
  building: Building;
  orbit: OrbitView;
  lighting: Lighting;
  materials: MaterialLibrary;
  post: PostProcessing;
  validation: ValidationPanel;
  player: Player;
  pointer: PointerLockControls;
  /** Enter first person (button click = user gesture for pointer lock). */
  walk: () => void;
  respawn: () => void;
  onCutChange: () => void;
  /** Called after the time of day changed (HUD clock). */
  onTimeChange: () => void;
  /** Adaptive resolution (created after the GUI). */
  adaptive: () => AdaptiveResolution;
  /** Show render statistics next to the fps. */
  onStats: (on: boolean) => void;
  /** How the mouse turns the view. */
  onLookMode: (mode: LookMode) => void;
}

/** "13.5" → "13:30". */
export function clock(h: number): string {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export interface GuiState {
  cutWalls: boolean;
  cutHeight: number;
  ceilingAndRoof: boolean;
  openDoors: boolean;
  fly: boolean;
  headBob: boolean;
  sensitivity: number;
  walkSpeed: number;
  runSpeed: number;
  roomLabels: boolean;
  openingLabels: boolean;
  unclassified: boolean;
  layers: Record<string, boolean>;
  hour: number;
  autoLights: boolean;
  roomBrightness: number;
  windowBrightness: number;
  textures: boolean;
  adaptiveResolution: boolean;
  stats: boolean;
  lookMode: LookMode;
}

export function createGui(ctx: GuiContext): { gui: GUI; state: GuiState; sync: () => void } {
  const { building, orbit, lighting, materials, post, validation, player, pointer } = ctx;
  const layerNames = building.debug.linework.children.map((c) => c.name).sort();
  const state: GuiState = {
    cutWalls: true,
    cutHeight: building.cut,
    ceilingAndRoof: true,
    openDoors: false,
    fly: player.fly,
    headBob: player.headBob,
    sensitivity: pointer.pointerSpeed,
    walkSpeed: CONFIG.player.walkSpeed,
    runSpeed: CONFIG.player.runSpeed,
    roomLabels: building.overlay('roomLabels'),
    openingLabels: building.overlay('openingLabels'),
    unclassified: building.overlay('unclassified'),
    layers: Object.fromEntries(layerNames.map((l) => [l, layerRoleOf(l) === 'furniture'])),
    hour: lighting.currentHour,
    autoLights: lighting.autoInterior,
    roomBrightness: 1,
    windowBrightness: 1,
    textures: materials.texturesEnabled,
    adaptiveResolution: CONFIG.performance.adaptiveResolution,
    stats: false,
    lookMode: CONFIG.player.lookMode,
  };

  const gui = new GUI({ title: 'Settings' });

  const walk = gui.addFolder('Walk');
  walk.add({ walk: () => ctx.walk() }, 'walk').name('Walk in (O)');
  walk.add({ respawn: () => ctx.respawn() }, 'respawn').name('Respawn at the entrance');
  walk
    .add(state, 'fly')
    .name('Fly / noclip (F)')
    .onChange((v: boolean) => player.setFly(v))
    .listen();
  walk
    .add(state, 'lookMode', { 'Move the mouse': 'mouse', 'Drag (left button)': 'drag', 'Capture mouse (Esc frees it)': 'pointerlock' })
    .name('Look around')
    .onChange((v: LookMode) => ctx.onLookMode(v));
  walk
    .add(state, 'headBob')
    .name('Head-bob')
    .onChange((v: boolean) => (player.headBob = v));
  walk
    .add(state, 'sensitivity', 0.2, 3, 0.05)
    .name('Mouse sensitivity')
    .onChange((v: number) => (pointer.pointerSpeed = v));
  walk
    .add(state, 'walkSpeed', 0.5, 3, 0.05)
    .name('Walk speed (m/s)')
    .onChange((v: number) => (CONFIG.player.walkSpeed = v));
  walk
    .add(state, 'runSpeed', 1, 6, 0.1)
    .name('Run speed (m/s)')
    .onChange((v: number) => (CONFIG.player.runSpeed = v));

  const view = gui.addFolder('Dollhouse');
  view
    .add(state, 'cutWalls')
    .name('Cut walls')
    .onChange((v: boolean) => {
      building.setDollhouse(v);
      ctx.onCutChange();
    })
    .listen();
  view
    .add(state, 'cutHeight', 0.3, CONFIG.heights.ceiling - 0.05, 0.05)
    .name('Cut height (m)')
    .onChange((v: number) => {
      building.setCutHeight(v);
      ctx.onCutChange();
    });
  view
    .add(state, 'ceilingAndRoof')
    .name('Ceiling + roof (uncut)')
    .onChange((v: boolean) => building.setCeilingVisible(v));
  view.add({ reset: () => orbit.reset() }, 'reset').name('Reset camera (R)');

  const doors = gui.addFolder('Doors');
  doors
    .add(state, 'openDoors')
    .name('Open all doors')
    .onChange((v: boolean) => building.setAllDoors(v));

  const dbg = gui.addFolder('Debug (dollhouse)');
  dbg
    .add(state, 'roomLabels')
    .name('Room labels')
    .onChange((v: boolean) => building.setOverlay('roomLabels', v));
  dbg
    .add(state, 'openingLabels')
    .name('Opening labels')
    .onChange((v: boolean) => building.setOverlay('openingLabels', v));
  dbg
    .add(state, 'unclassified')
    .name('Unclassified (red)')
    .onChange((v: boolean) => building.setOverlay('unclassified', v));
  dbg.add({ open: () => validation.toggle() }, 'open').name('Validation table (V)');
  const lw = dbg.addFolder('DXF linework');
  for (const l of layerNames) {
    const obj = building.debug.linework.getObjectByName(l);
    if (obj) obj.visible = state.layers[l];
    lw.add(state.layers, l).onChange((v: boolean) => {
      const o = building.debug.linework.getObjectByName(l);
      if (o) o.visible = v;
    });
  }
  lw.close();
  dbg.close();

  const light = gui.addFolder('Light & time');
  light
    .add(state, 'hour', CONFIG.time.minHour, CONFIG.time.maxHour, 0.05)
    .name('Time of day (T)')
    .onChange((v: number) => {
      lighting.setHour(v);
      ctx.onTimeChange();
    })
    .listen();
  light
    .add(state, 'autoLights')
    .name('Room lights follow time')
    .onChange((v: boolean) => {
      lighting.autoInterior = v;
      if (v) lighting.resetAuto();
    });
  light.add({ on: () => lighting.setAll(true) }, 'on').name('All room lights on');
  light.add({ off: () => lighting.setAll(false) }, 'off').name('All room lights off');
  light
    .add(state, 'roomBrightness', 0, 3, 0.05)
    .name('Room light level')
    .onChange((v: number) => (lighting.roomBrightness = v));
  light
    .add(state, 'windowBrightness', 0, 3, 0.05)
    .name('Window light level')
    .onChange((v: number) => {
      lighting.windowBrightness = v;
      lighting.setHour(lighting.currentHour);
    });

  const ps = post.settings;
  const render = gui.addFolder('Rendering');
  render
    .add(state, 'textures')
    .name('PBR textures')
    .onChange((v: boolean) => materials.setTexturesEnabled(v));
  render
    .add(ps, 'enabled')
    .name('Post-processing')
    .onChange(() => post.rebuild());
  render
    .add(ps, 'ao')
    .name('Ambient occlusion (N8AO)')
    .onChange(() => post.rebuild());
  render
    .add(ps, 'aoIntensity', 0, 6, 0.1)
    .name('AO intensity')
    .onChange(() => post.applyLive());
  render
    .add(ps, 'aoRadius', 0.1, 2, 0.05)
    .name('AO radius (m)')
    .onChange(() => post.applyLive());
  render
    .add(ps, 'bloom')
    .name('Bloom')
    .onChange(() => post.rebuild());
  render
    .add(ps, 'bloomIntensity', 0, 3, 0.05)
    .name('Bloom intensity')
    .onChange(() => post.applyLive());
  render
    .add(ps, 'smaa')
    .name('SMAA')
    .onChange(() => post.rebuild());
  render
    .add(state, 'adaptiveResolution')
    .name(`Adaptive resolution (${CONFIG.performance.targetFps} fps)`)
    .onChange((v: boolean) => {
      const a = ctx.adaptive();
      a.enabled = v;
      if (!v) a.reset();
    });
  render
    .add(state, 'stats')
    .name('Render stats')
    .onChange((v: boolean) => ctx.onStats(v));
  render.close();

  const sync = (): void => {
    state.cutWalls = building.isDollhouse;
    state.fly = player.fly;
    state.hour = lighting.currentHour;
  };
  return { gui, state, sync };
}
