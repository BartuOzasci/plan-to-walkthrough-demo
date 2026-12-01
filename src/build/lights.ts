/**
 * Lighting and time of day.
 * - Sun: soft PCF shadows, positioned by a simple solar model (latitude, day of year, hour)
 *   relative to the DXF north arrow; its shadow frustum is fitted tightly around the apartment.
 *   After dusk the same light becomes a faint moon.
 * - Sky fill: hemisphere light + the sky environment map (sky.ts).
 * - Window light: one shadow-free RectAreaLight per window / glazed door, tinted like the sky.
 * - Room lights (≈8): shadow-free point lights per room zone (pendant clusters, ceiling
 *   centres), toggled per zone (L) or automatically after dusk. Lamp materials of the zone glow
 *   with them. All of these are masked to their room so they never leak through walls.
 */
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { CONFIG } from '../config';
import { type Poly, pointInPoly, polyArea, type Ring, type Vec2 } from '../plan/geom';
import type { PlanModel, Room, Zone } from '../plan/model';
import type { CeilingBuild } from './ceiling';
import { MASK_BOXES } from './lightmask';
import type { MaterialLibrary } from './materials';
import type { SkyState, SkySystem } from './sky';

const DEG = Math.PI / 180;
const smooth = (a: number, b: number, x: number): number => THREE.MathUtils.smoothstep(x, a, b);

/** Black-body colour (Tanner Helland's fit), 1000–40000 K. */
export function kelvin(k: number, out = new THREE.Color()): THREE.Color {
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return out.setRGB(THREE.MathUtils.clamp(r, 0, 255) / 255, THREE.MathUtils.clamp(g, 0, 255) / 255, THREE.MathUtils.clamp(b, 0, 255) / 255, THREE.SRGBColorSpace);
}

/** Sun elevation and compass bearing (deg, 0 = north, 90 = east) at a solar hour. */
export function solarPosition(hour: number, latitudeDeg: number, dayOfYear: number): { elevation: number; bearing: number } {
  const phi = latitudeDeg * DEG;
  const decl = 23.44 * DEG * Math.sin((2 * Math.PI * (284 + dayOfYear)) / 365);
  const H = (hour - 12) * 15 * DEG;
  const sinEl = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
  const el = Math.asin(THREE.MathUtils.clamp(sinEl, -1, 1));
  const az = Math.atan2(-Math.cos(decl) * Math.sin(H), Math.sin(decl) * Math.cos(phi) - Math.cos(decl) * Math.cos(H) * Math.sin(phi));
  return { elevation: el / DEG, bearing: (((az / DEG) % 360) + 360) % 360 };
}

/** Axis-aligned rectangles covering an (orthogonal) ring: vertical strips, merged. */
export function ringRects(ring: Ring): { x0: number; y0: number; x1: number; y1: number }[] {
  const xs = [...new Set(ring.map((p) => Math.round(p.x * 1e4) / 1e4))].sort((a, b) => a - b);
  const strips: { x0: number; x1: number; iv: [number, number][] }[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i];
    const x1 = xs[i + 1];
    if (x1 - x0 < 1e-3) continue;
    const xm = (x0 + x1) / 2;
    const ys: number[] = [];
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % ring.length];
      if ((a.x <= xm && b.x > xm) || (b.x <= xm && a.x > xm)) ys.push(a.y + ((xm - a.x) / (b.x - a.x)) * (b.y - a.y));
    }
    ys.sort((a, b) => a - b);
    const iv: [number, number][] = [];
    for (let k = 0; k + 1 < ys.length; k += 2) iv.push([ys[k], ys[k + 1]]);
    const prev = strips[strips.length - 1];
    const same =
      prev && Math.abs(prev.x1 - x0) < 1e-6 && prev.iv.length === iv.length && prev.iv.every((p, k) => Math.abs(p[0] - iv[k][0]) < 1e-4 && Math.abs(p[1] - iv[k][1]) < 1e-4);
    if (same) prev.x1 = x1;
    else strips.push({ x0, x1, iv });
  }
  return strips.flatMap((s) => s.iv.map(([y0, y1]) => ({ x0: s.x0, y0, x1: s.x1, y1 })));
}

/** World-space mask boxes (x0, z0, x1, z1) for a plan polygon, at most MASK_BOXES. */
function maskBoxes(poly: Poly, margin: number): THREE.Vector4[] {
  let rects = ringRects(poly.outer).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
  if (rects.length > MASK_BOXES) {
    // Keep the largest; the rest share one bounding box.
    const rest = rects.slice(MASK_BOXES - 1);
    rects = [
      ...rects.slice(0, MASK_BOXES - 1),
      { x0: Math.min(...rest.map((r) => r.x0)), y0: Math.min(...rest.map((r) => r.y0)), x1: Math.max(...rest.map((r) => r.x1)), y1: Math.max(...rest.map((r) => r.y1)) },
    ];
  }
  // plan (x, y) → world (x, −y): z range is [−y1, −y0].
  return rects.map((r) => new THREE.Vector4(r.x0 - margin, -r.y1 - margin, r.x1 + margin, -r.y0 + margin));
}

const centroid = (pts: Vec2[]): Vec2 => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });
const nearest = (pts: Vec2[], q: Vec2): Vec2 => pts.reduce((best, p) => (Math.hypot(p.x - q.x, p.y - q.y) < Math.hypot(best.x - q.x, best.y - q.y) ? p : best));

export interface LightZone {
  id: string;
  label: string;
  room: Room;
  zone: Zone;
  lights: { light: THREE.PointLight; base: number }[];
  /** Wanted state. */
  on: boolean;
  /** Switched by the user (auto mode leaves it alone until "auto" is re-applied). */
  manual: boolean;
  /** Current fade level 0..1. */
  level: number;
}

export interface TimeState extends SkyState {
  hour: number;
  elevation: number;
  bearing: number;
  exposure: number;
}

export class Lighting {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly zones: LightZone[] = [];
  readonly windows: { light: THREE.RectAreaLight; outward: THREE.Vector3; base: number }[] = [];
  readonly group = new THREE.Group();
  autoInterior = true;
  /** Multiplier for all room lights (GUI). */
  roomBrightness = 1;
  windowBrightness = 1;
  private hour: number = CONFIG.time.initialHour;
  private readonly target = new THREE.Vector3();
  private readonly box = new THREE.Box3();
  state: TimeState;
  /** The sun moved: the shadow map needs a refresh (read and cleared by the render loop). */
  shadowDirty = true;

  constructor(
    scene: THREE.Scene,
    private readonly plan: PlanModel,
    ceiling: CeilingBuild,
    private readonly materials: MaterialLibrary,
    private readonly sky: SkySystem,
    private readonly renderer: THREE.WebGLRenderer,
  ) {
    RectAreaLightUniformsLib.init();
    this.group.name = 'lights';
    const L = CONFIG.lighting;
    const b = plan.bounds;
    const y0 = plan.balcony ? Math.min(b.y0, ...plan.balcony.slab.outer.map((p) => p.y)) : b.y0;
    this.target.set((b.x0 + b.x1) / 2, 1.2, -(y0 + b.y1) / 2);
    const m = L.sun.shadowMargin;
    this.box.set(new THREE.Vector3(b.x0 - m, -0.4, -b.y1 - m), new THREE.Vector3(b.x1 + m, CONFIG.heights.ceiling + CONFIG.heights.roofSlab + 0.2, -y0 + m));

    this.hemi = new THREE.HemisphereLight(L.hemi.skyDay, L.hemi.groundDay, L.hemi.day);
    this.sun = new THREE.DirectionalLight('#ffffff', L.sun.intensity);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(L.sun.shadowMapSize, L.sun.shadowMapSize);
    s.radius = L.sun.shadowRadius;
    s.bias = L.sun.shadowBias;
    s.normalBias = L.sun.shadowNormalBias;
    this.sun.target.position.copy(this.target);
    this.group.add(this.hemi, this.sun, this.sun.target);

    this.buildRoomLights(ceiling);
    this.buildWindowLights();
    scene.add(this.group);

    // Masks in scene order: the point lights and rect lights are only added here, in this order.
    materials.masks.setPointMasks(this.zones.flatMap((z) => z.lights.map(() => maskBoxes(z.room.poly, L.room.maskMargin))));
    this.state = this.compute(this.hour);
    this.setHour(this.hour);
  }

  // ---- construction ------------------------------------------------------------------------------

  private buildRoomLights(ceiling: CeilingBuild): void {
    const R = CONFIG.lighting.room;
    const H = CONFIG.heights.ceiling;
    const pendants = this.plan.furniturePlan.lights.filter((a) => a.kind === 'pendant');
    type Spot = { p: Vec2; h: number; pendant: boolean };
    const plans: { room: Room; zone: Zone; spots: Spot[]; area: number }[] = [];
    for (const room of this.plan.rooms) {
      for (const zone of room.zones) {
        const inZone = (p: Vec2): boolean => zone.polys.some((q) => pointInPoly(p, q));
        const area = zone.polys.reduce((s, q) => s + polyArea(q), 0);
        let spots: Spot[] = [];
        if (room.exterior) {
          // Balcony: a wall light beside the balcony door, on the facade.
          const door = this.plan.openings.find((o) => o.kind === 'door' && o.doorType === 'balcony');
          const side = door?.sides.find((sd) => sd.region.kind === 'room' && sd.region.roomId === room.id);
          if (door && side) {
            const g = door.gap;
            const w = side.sign === 1 ? g.depth + 0.25 : -0.25;
            spots.push({ p: { x: g.origin.x + g.u.x * (g.width + 0.35) + g.v.x * w, y: g.origin.y + g.u.y * (g.width + 0.35) + g.v.y * w }, h: 2.35, pendant: false });
          } else spots.push({ p: centroid(zone.polys[0].outer), h: 2.3, pendant: false });
          plans.push({ room, zone, spots, area });
          continue;
        }
        const grid = (ceiling.downlights.get(room.id) ?? []).filter(inZone);
        const cands = grid.length ? grid : [room.labelPos];
        // Pendant clusters (dining table, island) in this zone.
        const clusters: Vec2[][] = [];
        for (const a of pendants.filter((pa) => inZone(pa.position))) {
          const c = clusters.find((cl) => cl.some((q) => Math.hypot(q.x - a.position.x, q.y - a.position.y) < 1.0));
          if (c) c.push(a.position);
          else clusters.push([a.position]);
        }
        const pendantH = (pendants[0]?.height ?? 2) - 0.08;
        const n = area > R.secondLightArea ? 2 : 1;
        if (n === 1) {
          spots = clusters.length ? [{ p: centroid(clusters[0]), h: pendantH, pendant: true }] : [{ p: nearest(cands, centroid(cands)), h: H - R.belowCeiling, pendant: false }];
        } else {
          // Two lights: 2-means over the downlight grid, then snap one to a pendant cluster.
          const xs = cands.map((p) => p.x);
          const ys = cands.map((p) => p.y);
          const alongX = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
          const sorted = [...cands].sort((a, b) => (alongX ? a.x - b.x : a.y - b.y));
          let cs: Vec2[] = [sorted[0], sorted[sorted.length - 1]];
          for (let it = 0; it < 8; it++) {
            const groups: Vec2[][] = [[], []];
            for (const p of cands) groups[Math.hypot(p.x - cs[0].x, p.y - cs[0].y) <= Math.hypot(p.x - cs[1].x, p.y - cs[1].y) ? 0 : 1].push(p);
            cs = groups.map((g, k) => (g.length ? centroid(g) : cs[k]));
          }
          spots = cs.map((c) => ({ p: nearest(cands, c), h: H - R.belowCeiling, pendant: false }));
          if (clusters.length) {
            const pc = centroid(clusters[0]);
            const k = Math.hypot(spots[0].p.x - pc.x, spots[0].p.y - pc.y) <= Math.hypot(spots[1].p.x - pc.x, spots[1].p.y - pc.y) ? 0 : 1;
            spots[k] = { p: pc, h: pendantH, pendant: true };
          }
        }
        plans.push({ room, zone, spots, area });
      }
    }
    // Budget: drop second lights first.
    let total = plans.reduce((s, p) => s + p.spots.length, 0);
    for (const p of [...plans].sort((a, b) => a.area - b.area)) {
      if (total <= R.maxLights) break;
      if (p.spots.length > 1) {
        p.spots.pop();
        total--;
      }
    }
    const color = new THREE.Color(R.color);
    for (const p of plans) {
      if (!p.spots.length) continue;
      const bb = p.zone.polys.flatMap((q) => q.outer);
      const half = Math.hypot(Math.max(...bb.map((q) => q.x)) - Math.min(...bb.map((q) => q.x)), Math.max(...bb.map((q) => q.y)) - Math.min(...bb.map((q) => q.y))) / 2;
      const base = ((R.intensity * Math.sqrt(Math.max(4, p.area) / 12)) / Math.sqrt(p.spots.length)) * (p.room.exterior ? 0.5 : 1);
      const lights = p.spots.map((s, i) => {
        const l = new THREE.PointLight(color, 0, R.reach * half + 1, R.decay);
        l.name = `room-light:${p.zone.id}:${i}`;
        l.position.set(s.p.x, s.h, -s.p.y);
        this.group.add(l);
        return { light: l, base };
      });
      this.zones.push({
        id: p.zone.id,
        label: p.room.zones.length > 1 ? `${p.room.name} · ${p.zone.label}` : p.room.name,
        room: p.room,
        zone: p.zone,
        lights,
        on: false,
        manual: false,
        level: 0,
      });
    }
  }

  private buildWindowLights(): void {
    const W = CONFIG.lighting.windowLight;
    const boxes: THREE.Vector4[][] = [];
    for (const o of this.plan.openings) {
      if (this.windows.length >= W.max) break;
      let sill: number;
      let head: number;
      let interiorSign: 1 | -1;
      if (o.kind === 'window') {
        sill = o.sill;
        head = o.head;
        interiorSign = o.interiorSign;
      } else if (o.kind === 'door' && o.doorType === 'balcony') {
        sill = 0.05;
        head = o.head;
        interiorSign = o.interiorSign;
      } else continue;
      const side = o.sides.find((s) => s.sign === interiorSign);
      const room = side && side.region.kind === 'room' ? this.plan.rooms.find((r) => r.id === (side.region as { roomId: string }).roomId) : undefined;
      if (!room || room.exterior) continue;
      const g = o.gap;
      const wInner = interiorSign === 1 ? g.depth + W.inset : -W.inset;
      const c = { x: g.origin.x + g.u.x * (g.width / 2) + g.v.x * wInner, y: g.origin.y + g.u.y * (g.width / 2) + g.v.y * wInner };
      const light = new THREE.RectAreaLight('#ffffff', 0, g.width * 0.96, (head - sill) * 0.96);
      light.name = `window-light:${o.id}`;
      light.position.set(c.x, (sill + head) / 2, -c.y);
      const inward = new THREE.Vector3(g.v.x * interiorSign, 0, -g.v.y * interiorSign);
      light.lookAt(light.position.clone().add(inward));
      this.group.add(light);
      this.windows.push({ light, outward: inward.clone().negate(), base: (head - sill) * g.width });
      boxes.push(maskBoxes(room.poly, CONFIG.lighting.room.maskMargin));
    }
    this.materials.masks.setRectMasks(boxes);
  }

  // ---- time of day -------------------------------------------------------------------------------

  get currentHour(): number {
    return this.hour;
  }

  private compute(hour: number): TimeState {
    const T = CONFIG.time;
    const L = CONFIG.lighting;
    const { elevation, bearing } = solarPosition(hour, T.latitudeDeg, T.dayOfYear);
    const sunDir = this.bearingDir(bearing, elevation);
    const daylight = smooth(-10, 8, elevation);
    const night = 1 - smooth(-14, -3, elevation);
    const horizon = new THREE.Color('#c9d6df')
      .lerp(new THREE.Color('#e9b78c'), (1 - smooth(2, 14, elevation)) * smooth(-6, 2, elevation))
      .lerp(new THREE.Color(CONFIG.sky.nightHorizon).multiplyScalar(0.6), night);
    const ex = L.exposure;
    const exposure =
      elevation > 6 ? ex.day : elevation > -6 ? ex.dusk + (ex.day - ex.dusk) * smooth(-6, 6, elevation) : ex.night + (ex.dusk - ex.night) * smooth(-14, -6, elevation);
    return { hour, elevation, bearing, sunDir, daylight, night, horizon, exposure };
  }

  /** World direction towards a compass bearing / elevation, using the DXF north arrow. */
  private bearingDir(bearingDeg: number, elevationDeg: number): THREE.Vector3 {
    const n = this.plan.north;
    const e = { x: n.y, y: -n.x };
    const br = bearingDeg * DEG;
    const el = elevationDeg * DEG;
    const dx = Math.cos(br) * n.x + Math.sin(br) * e.x;
    const dy = Math.cos(br) * n.y + Math.sin(br) * e.y;
    return new THREE.Vector3(dx * Math.cos(el), Math.sin(el), -dy * Math.cos(el)).normalize();
  }

  setHour(hour: number): void {
    const T = CONFIG.time;
    const L = CONFIG.lighting;
    this.hour = THREE.MathUtils.clamp(hour, T.minHour, T.maxHour);
    const st = this.compute(this.hour);
    this.state = st;

    // Sun by day, a faint cool moon at night (same light, so the shadow setup stays fixed).
    const sunUp = smooth(-1.5, 6, st.elevation);
    const moon = st.night;
    const useMoon = st.elevation < -4;
    const dir = useMoon ? this.bearingDir((st.bearing + 180) % 360, 38) : st.sunDir;
    if (useMoon) {
      this.sun.color.set('#9fb4d8');
      this.sun.intensity = 0.18 * moon;
    } else {
      kelvin(1900 + 3900 * smooth(-1, 35, st.elevation), this.sun.color);
      this.sun.intensity = L.sun.intensity * sunUp;
    }
    this.fitShadow(dir);
    this.shadowDirty = true;

    const hm = L.hemi;
    this.hemi.intensity = hm.night + (hm.day - hm.night) * st.daylight;
    this.hemi.color.set(hm.skyNight).lerp(new THREE.Color(hm.skyDay), st.daylight);
    this.hemi.groundColor.set(hm.groundNight).lerp(new THREE.Color(hm.groundDay), st.daylight);
    const env = L.environment.night + (L.environment.day - L.environment.night) * st.daylight;
    this.sky.apply(st, env);
    this.renderer.toneMappingExposure = st.exposure;

    // Window light: sky colour; brighter on the sun side.
    const W = L.windowLight;
    const skyCol = new THREE.Color(W.colorDay)
      .lerp(new THREE.Color(W.colorLow), (1 - smooth(4, 18, st.elevation)) * smooth(-5, 3, st.elevation))
      .lerp(new THREE.Color(W.colorDusk), 1 - smooth(-8, 0, st.elevation));
    const horiz = new THREE.Vector3(st.sunDir.x, 0, st.sunDir.z).normalize();
    for (const w of this.windows) {
      const facing = Math.max(0, w.outward.dot(horiz)) * sunUp;
      w.light.color.copy(skyCol);
      w.light.intensity = W.intensity * this.windowBrightness * (smooth(-9, 10, st.elevation) * 0.97 + 0.03 * (1 - moon)) * (1 + W.sunFacingBoost * facing);
    }

    if (this.autoInterior) {
      const dark = st.elevation < T.autoLightsBelowDeg;
      for (const z of this.zones) if (!z.manual) z.on = dark;
    }
  }

  /** Orthographic shadow frustum tightly around the apartment, seen from `dir`. */
  private fitShadow(dir: THREE.Vector3): void {
    const dist = 40;
    this.sun.position.copy(this.target).addScaledVector(dir, dist);
    this.sun.updateMatrixWorld();
    this.sun.target.updateMatrixWorld();
    const cam = this.sun.shadow.camera;
    cam.position.copy(this.sun.position);
    cam.lookAt(this.target);
    cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    const p = new THREE.Vector3();
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? this.box.max.x : this.box.min.x, i & 2 ? this.box.max.y : this.box.min.y, i & 4 ? this.box.max.z : this.box.min.z).applyMatrix4(inv);
      min.min(p);
      max.max(p);
    }
    cam.left = min.x;
    cam.right = max.x;
    cam.bottom = min.y;
    cam.top = max.y;
    cam.near = Math.max(0.1, -max.z - 1);
    cam.far = -min.z + 1;
    cam.updateProjectionMatrix();
    this.sun.shadow.needsUpdate = true;
  }

  // ---- room lights ---------------------------------------------------------------------------------

  zoneById(id: string): LightZone | undefined {
    return this.zones.find((z) => z.id === id);
  }

  /** Toggle a zone's lights (manual override). Returns the zone. */
  toggleZone(id: string): LightZone | undefined {
    const z = this.zoneById(id);
    if (!z) return undefined;
    z.on = !z.on;
    z.manual = true;
    return z;
  }

  setAll(on: boolean): void {
    for (const z of this.zones) {
      z.on = on;
      z.manual = true;
    }
  }

  /** Back to automatic switching (lights follow the time of day). */
  resetAuto(): void {
    for (const z of this.zones) z.manual = false;
    this.setHour(this.hour);
  }

  get roomLightCount(): number {
    return this.zones.reduce((s, z) => s + z.lights.length, 0);
  }

  update(dt: number): void {
    const R = CONFIG.lighting.room;
    const rate = dt / Math.max(0.01, R.fadeSeconds);
    for (const z of this.zones) {
      const target = z.on ? 1 : 0;
      z.level = target > z.level ? Math.min(target, z.level + rate) : Math.max(target, z.level - rate);
      // Perceptual fade (bulb warm-up).
      const k = z.level * z.level;
      for (const l of z.lights) l.light.intensity = l.base * k * this.roomBrightness;
      for (const { key, material } of this.materials.lampMaterials(z.id)) {
        const on = R.lampOn[key] ?? 1;
        material.emissiveIntensity = R.lampOff + (on - R.lampOff) * k;
      }
    }
  }
}
