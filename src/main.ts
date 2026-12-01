/**
 * Ev 3D — DXF floor plan → walkable apartment.
 * Step 1: DXF → walls with openings, floors, dollhouse view, validation table.
 * Step 2: first person (pointer lock, WASD, run, jump, fly), capsule collision, doors on E.
 * Step 3: furniture and decor from the DXF furniture layer plus generated extras.
 * Step 4: PBR textures, sky + image-based lighting, sun / time of day, room lights (L),
 *         post-processing (N8AO, bloom, SMAA).
 * Step 5: minimap (M), teleports (1–9), performance pass (on-demand shadows, merged door
 *         meshes, cheap glass, adaptive resolution, render stats).
 */
import './style.css';
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Building } from './build/building';
import { Lighting } from './build/lights';
import { MaterialLibrary } from './build/materials';
import { SkySystem } from './build/sky';
import { TextureLibrary } from './build/textures';
import { CONFIG, MATERIALS } from './config';
import { CollisionWorld } from './controls/collision';
import { Interactor } from './controls/interact';
import { ModeController } from './controls/modes';
import { OrbitView } from './controls/orbit';
import { Player, PlayerMarker } from './controls/player';
import { findTeleportSpot } from './controls/teleport';
import { loadDxf, logLayerCounts } from './dxf/load';
import { analyzePlan } from './plan/analyze';
import { fmt, rectCenter } from './plan/geom';
import { type PlanModel, zoneAt } from './plan/model';
import { formatReport, hasReferenceFacts, logReport, reportFor, type ValidationReport } from './plan/validate';
import { AdaptiveResolution } from './render/adaptive';
import { PostProcessing } from './render/post';
import { clock, createGui } from './ui/gui';
import { Hud } from './ui/hud';
import { Loading, nextFrame } from './ui/loading';
import { Minimap } from './ui/minimap';
import { StartScreen } from './ui/start';
import { ValidationPanel } from './ui/validation';

declare global {
  interface Window {
    /** Debug handle for the browser console. */
    ev?: {
      plan: PlanModel;
      building: Building;
      report: ValidationReport;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      orbit: OrbitView;
      player: Player;
      world: CollisionWorld;
      modes: ModeController;
      renderer: THREE.WebGLRenderer;
      lighting: Lighting;
      sky: SkySystem;
      post: PostProcessing;
      materials: MaterialLibrary;
      textures: TextureLibrary;
      minimap: Minimap;
      adaptive: AdaptiveResolution;
      /** Live config (tunables can be changed from the console). */
      config: typeof CONFIG;
    };
  }
}

async function main(): Promise<void> {
  const loading = new Loading();
  loading.set('Loading DXF…');

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.view.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Tone mapping: PostProcessing sets it (in the effect chain, or on the renderer when off).
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Shadows are re-rendered only when something moved (see the render loop).
  renderer.shadowMap.autoUpdate = !CONFIG.performance.shadowsOnDemand;
  // Draw calls are counted per frame (the post chain renders several times).
  renderer.info.autoReset = false;
  renderer.localClippingEnabled = true;
  renderer.domElement.className = 'view';
  renderer.domElement.tabIndex = 0;
  document.body.appendChild(renderer.domElement);
  // A lost GPU context (driver reset, GPU switch) cannot be recovered cleanly: offer a reload.
  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    const box = document.createElement('div');
    box.className = 'context-lost';
    box.innerHTML = '<p>The graphics context was lost (GPU reset).</p><button>Reload</button>';
    box.querySelector('button')?.addEventListener('click', () => window.location.reload());
    document.body.appendChild(box);
  });

  const labels = new CSS2DRenderer();
  labels.setSize(window.innerWidth, window.innerHeight);
  labels.domElement.className = 'labels';
  document.body.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.view.fov, window.innerWidth / window.innerHeight, CONFIG.view.near, CONFIG.view.far);

  // ---- DXF → plan ------------------------------------------------------------------------
  // `?dxf=other.dxf` loads another drawing from /public (file names only).
  const requested = new URLSearchParams(window.location.search).get('dxf');
  const file = requested && /^[\w.-]+\.dxf$/i.test(requested) ? requested : CONFIG.dxf.file;
  // The fact-based fallback only stands in for the sample drawing; other files must load.
  const load = await loadDxf(`${import.meta.env.BASE_URL}${file}`, file === CONFIG.dxf.file);
  logLayerCounts(load);
  loading.set('Analysing the plan…');
  await nextFrame();
  const plan = analyzePlan(load);
  document.title = `${plan.title} — Plan to Walkthrough`;
  const report = reportFor(plan, load);
  for (const m of load.messages) console.info(`[dxf] ${m}`);
  logReport(report);
  console.log(formatReport(report));
  for (const w of plan.warnings) console.warn(`[plan] ${w}`);

  // ---- textures ----------------------------------------------------------------------------
  loading.set('Loading textures…');
  await nextFrame();
  const textureKeys = Object.values(MATERIALS).flatMap((d) => ('texture' in d && d.texture ? [d.texture] : []));
  const textures = await TextureLibrary.load(renderer, textureKeys, async (text) => {
    loading.set(text);
    await nextFrame();
  });
  console.log(`[textures] ${textures.sets.size} sets: ${textures.summary()}`);
  for (const r of textures.report) if (r.source !== 'file') console.warn(`[textures] ${r.key}: ${r.source}${r.note ? ` (${r.note})` : ''}`);

  // ---- 3D --------------------------------------------------------------------------------
  loading.set('Building the apartment…');
  await nextFrame();
  const materials = new MaterialLibrary();
  materials.setTextures(textures);
  const building = new Building(plan, load.entities, materials);
  scene.add(building.root);

  loading.set('Sky, sun and lights…');
  await nextFrame();
  const sky = new SkySystem(scene, renderer, plan, materials);
  console.log(`[sky] ${await sky.loadHdri()}`);
  const lighting = new Lighting(scene, plan, building.ceiling, materials, sky, renderer);
  console.log(
    `[lights] sun + hemisphere, ${lighting.windows.length} window lights, ${lighting.roomLightCount} room lights in ${lighting.zones.length} zones: ${lighting.zones.map((z) => `${z.label} ×${z.lights.length}`).join(', ')}`,
  );
  const post = new PostProcessing(renderer, scene, camera);
  console.log(`[post] ${post.describe()}`);
  console.log(`[build] ${building.stats.meshes} meshes, ${building.stats.triangles.toLocaleString()} triangles, ${building.stats.buildMs} ms`);
  const fs = building.furniture.stats;
  console.log(`[furniture] ${fs.items} items (${fs.parts} parts) → ${fs.meshes} meshes, ${fs.instanced} instanced, ${building.furniture.openables.length} openable doors`);

  loading.set('Preparing collisions…');
  await nextFrame();
  const t0 = performance.now();
  const world = new CollisionWorld(building, plan);
  console.log(`[collision] ${world.triangleCount.toLocaleString()} triangles (static + ${world.doors.size} door leaves), ${Math.round(performance.now() - t0)} ms`);

  // ---- player ----------------------------------------------------------------------------
  const player = new Player(camera, world);
  const spawnPlan = plan.spawn ?? { position: rectCenter(plan.bounds), facing: { x: 0, y: -1 } };
  player.setSpawn(new THREE.Vector3(spawnPlan.position.x, 0, -spawnPlan.position.y), new THREE.Vector3(spawnPlan.facing.x, 0, -spawnPlan.facing.y));
  player.respawn(false);
  const marker = new PlayerMarker();
  scene.add(marker.group);
  const pointer = new PointerLockControls(camera, renderer.domElement);
  pointer.pointerSpeed = CONFIG.player.mouseSensitivity;
  const interactor = new Interactor(camera, building.openings.doors, world, building.furniture.openables);

  // ---- UI --------------------------------------------------------------------------------
  const orbit = new OrbitView(camera, renderer.domElement, plan);
  const source = load.source === 'dxf' ? `${file} · ${load.acadVersion} · ${load.units.name}` : 'FALLBACK: built from the reference facts';
  const netArea = plan.rooms.filter((r) => !r.exterior).reduce((s, r) => s + (r.areaText ?? r.area), 0);
  const subtitle = `${plan.rooms.length} rooms · ${fmt(netArea)} m² net · ${plan.openings.length} openings · ${source}`;
  const hud = new Hud(plan.title, subtitle, plan.rooms.length);
  const validation = new ValidationPanel(report, { title: plan.title, source, layerRows: load.layerCounts });
  validation.toggle(false);

  let modes: ModeController | null = null;
  let showStats = false;
  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight);
  };
  const adaptive = new AdaptiveResolution((ratio) => {
    renderer.setPixelRatio(ratio);
    resize();
    console.info(`[perf] pixel ratio → ${ratio.toFixed(2)} (${adaptive.fps.toFixed(0)} fps)`);
  });
  renderer.setPixelRatio(adaptive.ratio);
  const teleportTo = (index: number): void => {
    const room = plan.rooms.find((r) => r.index === index);
    if (!room) {
      hud.toast(`No room ${index}`);
      return;
    }
    const spot = findTeleportSpot(room, world);
    if (!spot) {
      hud.toast(`No free spot found in ${room.name}`);
      return;
    }
    modes?.teleport(spot);
    hud.toast(`${index} · ${room.name}`);
  };
  const minimap = new Minimap(plan, load.entities, { onPickRoom: (room) => teleportTo(room.index) });
  const start = new StartScreen({
    title: plan.title,
    subtitle,
    validation: report.totals,
    validationLabel: report.label,
    samples: CONFIG.dxf.samples.map((s) => ({ ...s, current: s.file === file })),
    onWalk: () => modes?.walk(),
    onDollhouse: () => modes?.dollhouse(),
    onValidation: () => validation.toggle(),
  });
  const updateInfo = (): void =>
    hud.setInfo(`${building.isDollhouse ? `Dollhouse view — walls cut at ${building.cut.toFixed(2)} m` : 'Orbit view — walls at full height'} · ${clock(lighting.currentHour)}`);
  const gui = createGui({
    building,
    orbit,
    lighting,
    materials,
    post,
    validation,
    player,
    pointer,
    walk: () => modes?.walk(),
    respawn: () => modes?.respawn(),
    onCutChange: updateInfo,
    onTimeChange: () => updateInfo(),
    adaptive: () => adaptive,
    onStats: (on) => (showStats = on),
    onPointerLock: (on) => modes?.setLookMode(on ? 'pointerlock' : 'drag'),
  });
  hud.setValidation(report.totals, () => validation.toggle(), report.label);
  if (!hasReferenceFacts(load)) console.info(`[validate] ${file}: no reference facts — showing what was detected`);
  modes = new ModeController({
    camera,
    dom: renderer.domElement,
    pointer,
    orbit,
    building,
    plan,
    player,
    marker,
    interactor,
    hud,
    start,
    validation,
    gui: gui.gui,
    onModeChange: () => {
      gui.sync();
      updateInfo();
    },
    onToggleLights: () => {
      const here = zoneAt(plan, { x: player.position.x, y: -player.position.z });
      const z = here ? lighting.toggleZone(here.zone.id) : undefined;
      hud.toast(z ? `${z.label} — lights ${z.on ? 'on' : 'off'}` : 'No room lights here');
    },
    onStepTime: (hours) => {
      const span = CONFIG.time.maxHour - CONFIG.time.minHour;
      let h = lighting.currentHour + hours;
      if (h > CONFIG.time.maxHour + 1e-6) h -= span;
      if (h < CONFIG.time.minHour - 1e-6) h += span;
      lighting.setHour(h);
      gui.sync();
      updateInfo();
      hud.toast(`${clock(lighting.currentHour)} · sun ${lighting.state.elevation.toFixed(0)}°`);
    },
    onTeleport: teleportTo,
    onMap: () => {
      const m = minimap.cycle();
      hud.toast(m === 'large' ? 'Map' : m === 'corner' ? 'Minimap' : 'Map hidden', 0.9);
    },
  });
  updateInfo();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    resize();
    labels.setSize(window.innerWidth, window.innerHeight);
  });

  window.ev = { plan, building, report, scene, camera, orbit, player, world, modes, renderer, lighting, sky, post, materials, textures, minimap, adaptive, config: CONFIG };

  // A swinging leaf stops when it would hit the player (and continues once the way is clear).
  const doorBlocked = (door: Parameters<CollisionWorld['doorPenetration']>[0]): boolean =>
    !player.fly && world.doorPenetration(door, player.capsule(), CONFIG.player.radius) > 0.004;

  const timer = new THREE.Timer();
  timer.connect(document);
  const controller = modes;
  const _dir = new THREE.Vector3();
  let labelsShown = true;
  let statsAcc = 0;
  let cpuMs = 0;
  renderer.setAnimationLoop((t) => {
    const c0 = performance.now();
    timer.update(t);
    const raw = timer.getDelta();
    const dt = Math.min(0.1, raw);
    adaptive.update(raw);
    controller.update(dt);
    const moved = building.update(dt, doorBlocked);
    if (moved || lighting.shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
      lighting.shadowDirty = false;
    }
    orbit.update(dt);
    lighting.update(dt);
    sky.update(dt, camera);
    renderer.info.reset();
    post.render(dt);
    // Labels only exist in the dollhouse: one more pass after leaving it hides them.
    if (building.isDollhouse || labelsShown) labels.render(scene, camera);
    labelsShown = building.isDollhouse;
    // Minimap: player position, view direction, lit rooms.
    const walking = controller.mode === 'walk';
    minimap.setContext(walking);
    camera.getWorldDirection(_dir);
    minimap.setLit(lighting.zones.filter((z) => z.on).map((z) => z.room.id));
    minimap.update(player.position, _dir, 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect));
    hud.tick(dt);
    cpuMs += (performance.now() - c0 - cpuMs) * 0.1;
    statsAcc += dt;
    if (statsAcc > 0.5) {
      statsAcc = 0;
      const i = renderer.info.render;
      hud.setStats(showStats ? `${cpuMs.toFixed(1)} ms cpu · ${i.calls} calls · ${(i.triangles / 1000).toFixed(0)}k tris · ×${adaptive.ratio.toFixed(2)}` : null);
    }
  });

  loading.done();
}

main().catch((err: unknown) => {
  console.error(err);
  const el = document.querySelector('.loading .loading-text');
  const msg = `Failed to build the apartment:\n${err instanceof Error ? err.message : String(err)}`;
  if (el) {
    el.textContent = msg;
    el.parentElement?.classList.add('error');
  } else {
    document.body.textContent = msg;
  }
});
