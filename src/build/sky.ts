/**
 * Sky and surroundings:
 * - Preetham sky with drifting clouds (three/addons Sky) plus a night dome with stars.
 * - Image-based lighting: the sky is prefiltered with PMREM into scene.environment whenever the
 *   time of day changes enough. An optional HDRI (CONFIG.sky.hdri) replaces it by day.
 * - A distant city (box buildings, lit windows at night) and trees around the building.
 */
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { CONFIG } from '../config';
import { pointInPoly, type Vec2 } from '../plan/geom';
import type { PlanModel } from '../plan/model';
import type { MaterialLibrary } from './materials';
import { MeshBuilder } from './meshkit';
import { rng } from './furniture/parts';

const NIGHT_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const NIGHT_FRAG = /* glsl */ `
uniform vec3 zenith;
uniform vec3 horizon;
uniform float night;
uniform float stars;
uniform float time;
varying vec3 vDir;
float h13( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
void main() {
  vec3 d = normalize( vDir );
  float up = max( d.y, 0.0 );
  vec3 col = mix( horizon, zenith, pow( up, 0.45 ) ) * night;
  // Stars: one candidate per cell of a direction grid, faded towards the horizon.
  vec3 g = d * 220.0;
  vec3 c = floor( g );
  float h = h13( c );
  if ( h > 0.9975 && d.y > 0.04 ) {
    vec3 f = fract( g ) - 0.5;
    float s = smoothstep( 0.32, 0.0, length( f ) );
    float tw = 0.75 + 0.25 * sin( time * ( 1.0 + h * 3.0 ) + h * 40.0 );
    col += vec3( 1.0, 0.96, 0.9 ) * s * tw * stars * smoothstep( 0.04, 0.25, d.y ) * ( h - 0.9975 ) * 900.0;
  }
  gl_FragColor = vec4( col, 1.0 );
}`;

/**
 * Relative sun irradiance in the Preetham model (as Sky.js computes it), 1 at 45°. Used to keep
 * the dusk sky visible: a camera would open up as the light fades.
 */
export function skyGain(elevationDeg: number): number {
  const irradiance = (el: number): number => Math.max(0, 1 - Math.exp(-((1.6110731556870734 - (Math.PI / 2 - el * (Math.PI / 180))) / 1.5)));
  const f = irradiance(elevationDeg) / irradiance(45);
  return THREE.MathUtils.clamp(Math.pow(1 / Math.max(f, 1e-4), CONFIG.sky.duskAdaptation), 1, CONFIG.sky.maxSkyGain);
}

/** Sky.js with an output gain uniform. */
function skyWithGain(): Sky {
  const sky = new Sky();
  const m = sky.material;
  m.uniforms.skyGain = { value: 1 };
  const from = 'gl_FragColor = vec4( texColor, 1.0 );';
  if (!m.fragmentShader.includes(from)) throw new Error('sky: three.js Sky shader changed');
  m.fragmentShader = m.fragmentShader.replace('void main() {', 'uniform float skyGain;\nvoid main() {').replace(from, 'gl_FragColor = vec4( texColor * skyGain, 1.0 );');
  return sky;
}

export interface SkyState {
  /** Unit vector towards the sun (world). */
  sunDir: THREE.Vector3;
  /** 0 = day, 1 = full night. */
  night: number;
  /** Sky brightness 0..1 (twilight → day). */
  daylight: number;
  /** Fog / horizon colour. */
  horizon: THREE.Color;
}

export class SkySystem {
  readonly sky = skyWithGain();
  readonly nightDome: THREE.Mesh;
  readonly city: THREE.Group;
  readonly trees: THREE.Group;
  private readonly nightMaterial: THREE.ShaderMaterial;
  private readonly envScene = new THREE.Scene();
  private readonly pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private hdri: { env: THREE.Texture; background: THREE.Texture } | null = null;
  private lastEnvKey = '';
  private readonly scene: THREE.Scene;
  private readonly cityMaterials: THREE.MeshStandardMaterial[];
  private readonly envGroundMaterial: THREE.MeshBasicMaterial;

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    plan: PlanModel,
    materials: MaterialLibrary,
  ) {
    const S = CONFIG.sky;
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);

    // Sky box: inside the camera's far plane (corners included).
    const far = CONFIG.view.far;
    this.sky.scale.setScalar((far * 0.95 * 2) / Math.sqrt(3));
    this.sky.renderOrder = -2;
    this.sky.frustumCulled = false;
    const u = this.sky.material.uniforms;
    u.turbidity.value = S.turbidity;
    u.rayleigh.value = S.rayleigh;
    u.mieCoefficient.value = S.mieCoefficient;
    u.mieDirectionalG.value = S.mieDirectionalG;
    u.cloudCoverage.value = 0.32;
    u.cloudDensity.value = 0.35;

    this.nightMaterial = new THREE.ShaderMaterial({
      name: 'night-dome',
      uniforms: {
        zenith: { value: new THREE.Color(S.nightZenith) },
        horizon: { value: new THREE.Color(S.nightHorizon) },
        night: { value: 0 },
        stars: { value: 1 },
        time: { value: 0 },
      },
      vertexShader: NIGHT_VERT,
      fragmentShader: NIGHT_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
    });
    this.nightDome = new THREE.Mesh(new THREE.SphereGeometry(far * 0.9, 48, 24), this.nightMaterial);
    this.nightDome.renderOrder = -1;
    this.nightDome.frustumCulled = false;
    scene.add(this.sky, this.nightDome);

    // Environment scene: the same sky without the sun disc, the night dome and a dark ground.
    const envSky = skyWithGain();
    envSky.scale.setScalar(100);
    envSky.material.uniforms = { ...u, showSunDisc: { value: 0 }, cloudCoverage: { value: 0.32 } };
    const envNight = new THREE.Mesh(new THREE.SphereGeometry(45, 32, 16), this.nightMaterial);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 32), new THREE.MeshBasicMaterial({ color: '#4a4740' }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -3;
    this.envGroundMaterial = ground.material;
    this.envScene.add(envSky, envNight, ground);

    this.city = this.buildCity(plan, materials);
    this.cityMaterials = (['cityFacade', 'cityFacadeWarm', 'cityFacadeGrey'] as const).map((k) => {
      const m = materials.get(k, false);
      m.emissive = new THREE.Color('#ffd49a');
      m.emissiveIntensity = 0;
      return m;
    });
    this.trees = this.buildTrees(plan, materials);
    scene.add(this.city, this.trees);
    scene.fog = new THREE.Fog('#c9d6df', S.fogNear, S.fogFar);
  }

  /** Load the optional HDRI (resolves even when it is missing). */
  async loadHdri(): Promise<string> {
    const H = CONFIG.sky.hdri;
    if (!H.file) return 'procedural sky (no HDRI configured)';
    try {
      const tex = await new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}${H.file}`);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const env = this.pmrem.fromEquirectangular(tex).texture;
      this.hdri = { env, background: tex };
      const rot = (H.rotationDeg * Math.PI) / 180;
      this.scene.environmentRotation.set(0, rot, 0);
      this.scene.backgroundRotation.set(0, rot, 0);
      return `HDRI ${H.file}`;
    } catch (err) {
      console.warn(`[sky] HDRI ${H.file} could not be loaded — using the procedural sky`, err);
      return `procedural sky (HDRI ${H.file} failed)`;
    }
  }

  private buildCity(plan: PlanModel, materials: MaterialLibrary): THREE.Group {
    const C = CONFIG.sky.city;
    const r = rng(C.seed);
    const b = plan.bounds;
    const c: Vec2 = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
    const gz = -CONFIG.heights.floorElevation;
    const mb = new MeshBuilder();
    const placed: { x: number; y: number; r: number }[] = [];
    let tries = 0;
    while (placed.length < C.count && tries++ < C.count * 30) {
      const a = r() * Math.PI * 2;
      // Denser near the inner ring.
      const dist = C.innerRadius + Math.pow(r(), 1.6) * (C.outerRadius - C.innerRadius);
      const w = C.minWidth + r() * (C.maxWidth - C.minWidth);
      const d = C.minWidth + r() * (C.maxWidth - C.minWidth);
      const x = c.x + Math.cos(a) * dist;
      const y = c.y + Math.sin(a) * dist;
      const rad = Math.hypot(w, d) / 2;
      if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + rad + C.spacing)) continue;
      placed.push({ x, y, r: rad });
      // Taller further away (skyline), with variation.
      const t = (dist - C.innerRadius) / (C.outerRadius - C.innerRadius);
      const h = C.minHeight + (C.maxHeight - C.minHeight) * Math.min(1, 0.25 + 0.75 * t) * (0.45 + r() * 0.55);
      const storeys = Math.max(3, Math.round(h / 3));
      const top = gz + storeys * 3;
      const ang = Math.round((r() - 0.5) * 2) * 0.12 + (r() < 0.5 ? 0 : Math.PI / 2);
      const u = { x: Math.cos(ang), y: Math.sin(ang) };
      const v = { x: -u.y, y: u.x };
      const o = { x: x - u.x * (w / 2) - v.x * (d / 2), y: y - u.y * (w / 2) - v.y * (d / 2) };
      const facade = (['cityFacade', 'cityFacadeWarm', 'cityFacadeGrey'] as const)[Math.floor(r() * 3)];
      mb.get(facade).obox(o, u, v, [0, w], [0, d], [gz, top], { top: false, bottom: false });
      mb.get('cityRoof').obox(o, u, v, [0, w], [0, d], [top, top + 0.6], { bottom: false });
    }
    const group = mb.build(materials, 'city', { castShadow: false, receiveShadow: false, clipped: false });
    group.name = 'city';
    return group;
  }

  private buildTrees(plan: PlanModel, materials: MaterialLibrary): THREE.Group {
    const T = CONFIG.sky.trees;
    const r = rng(T.seed);
    const b = plan.bounds;
    const c: Vec2 = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
    const gz = -CONFIG.heights.floorElevation;
    const spots: { p: Vec2; h: number; s: number }[] = [];
    let tries = 0;
    while (spots.length < T.count && tries++ < T.count * 40) {
      const a = r() * Math.PI * 2;
      const dist = T.innerRadius + r() * (T.outerRadius - T.innerRadius);
      const p = { x: c.x + Math.cos(a) * dist, y: c.y + Math.sin(a) * dist };
      // Keep clear of the building and its pavement apron.
      if (p.x > b.x0 - 6 && p.x < b.x1 + 6 && p.y > b.y0 - 8 && p.y < b.y1 + 6) continue;
      if (plan.envelope.some((e) => pointInPoly(p, e))) continue;
      if (spots.some((s) => Math.hypot(s.p.x - p.x, s.p.y - p.y) < 4.5)) continue;
      spots.push({ p, h: 5 + r() * 5, s: 0.8 + r() * 0.5 });
    }
    const group = new THREE.Group();
    group.name = 'trees';
    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 1, 8);
    trunkGeo.translate(0, 0.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1, 2);
    const trunks = new THREE.InstancedMesh(trunkGeo, materials.get('treeTrunk', false), spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, materials.get('treeCanopy', false), spots.length * 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    spots.forEach((s, i) => {
      const pos = new THREE.Vector3(s.p.x, gz, -s.p.y);
      trunks.setMatrixAt(i, m.compose(pos, q, new THREE.Vector3(s.s, s.h * 0.55, s.s)));
      for (let k = 0; k < 2; k++) {
        const rad = (1.6 + r() * 1.2) * s.s * (k ? 0.75 : 1);
        const cpos = pos.clone().add(new THREE.Vector3((r() - 0.5) * 0.8, s.h * (k ? 0.8 : 0.62), (r() - 0.5) * 0.8));
        crowns.setMatrixAt(i * 2 + k, m.compose(cpos, q, new THREE.Vector3(rad, rad * 0.85, rad)));
        crowns.setColorAt(i * 2 + k, col.setHSL(0.24 + r() * 0.06, 0.25 + r() * 0.15, 0.75 + r() * 0.25));
      }
    });
    for (const im of [trunks, crowns]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
    }
    group.add(trunks, crowns);
    return group;
  }

  /** Apply the time-of-day state; re-filters the environment map when it changed enough. */
  apply(state: SkyState, envIntensity: number): void {
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(state.sunDir);
    u.skyGain.value = skyGain((Math.asin(THREE.MathUtils.clamp(state.sunDir.y, -1, 1)) * 180) / Math.PI);
    this.nightMaterial.uniforms.night.value = state.night;
    this.envGroundMaterial.color.setRGB(0.29, 0.28, 0.25).multiplyScalar(0.05 + 0.95 * state.daylight);
    (this.scene.fog as THREE.Fog).color.copy(state.horizon);
    for (const m of this.cityMaterials) m.emissiveIntensity = 1.6 * state.night;

    const H = CONFIG.sky.hdri;
    // The HDRI stands for a daytime sky: fade to the procedural night sky after sunset.
    const useHdri = this.hdri !== null && state.daylight > 0.4;
    if (this.hdri && useHdri) {
      this.scene.environment = this.hdri.env;
      this.scene.environmentIntensity = envIntensity * H.intensity;
      if (H.background) {
        this.scene.background = this.hdri.background;
        this.scene.backgroundIntensity = H.intensity * (0.3 + 0.7 * state.daylight);
      }
      this.sky.visible = !H.background;
      this.nightDome.visible = !H.background;
      return;
    }
    this.sky.visible = true;
    this.nightDome.visible = true;
    this.scene.background = null;
    this.scene.environmentIntensity = envIntensity;
    // Quantised key: re-filter only when the sun moved noticeably.
    const step = CONFIG.sky.envUpdateHours * 15 * (Math.PI / 180);
    const key = `${Math.round(state.sunDir.x / step)}:${Math.round(state.sunDir.y / step)}:${Math.round(state.sunDir.z / step)}:${Math.round(state.night * 20)}`;
    if (key === this.lastEnvKey && this.envTarget) return;
    this.lastEnvKey = key;
    const target = this.pmrem.fromScene(this.envScene, 0, 0.1, 500);
    this.envTarget?.dispose();
    this.envTarget = target;
    this.scene.environment = target.texture;
  }

  /** Keep the sky centred on the camera; animate clouds and stars. */
  update(dt: number, camera: THREE.Camera): void {
    this.sky.position.copy(camera.position);
    this.nightDome.position.copy(camera.position);
    const u = this.sky.material.uniforms;
    u.time.value += dt;
    this.nightMaterial.uniforms.time.value += dt;
  }
}
