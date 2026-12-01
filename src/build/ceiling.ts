/**
 * Ceilings per interior room and recessed downlight fixtures (instanced). The lenses are one
 * instanced mesh per light zone so they glow with their zone's lights; the fixture positions are
 * exposed per room for the lighting.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { distToRing, pointInPoly, pointInRing, type Vec2 } from '../plan/geom';
import { type PlanModel, zoneAt } from '../plan/model';
import type { MaterialLibrary } from './materials';
import { MeshBuilder, world } from './meshkit';

export interface CeilingBuild {
  group: THREE.Group;
  /** Downlight positions (plan coordinates) per room id. */
  downlights: Map<string, Vec2[]>;
}

function downlightGrid(plan: PlanModel, roomId: string): Vec2[] {
  const C = CONFIG.ceiling;
  const room = plan.rooms.find((r) => r.id === roomId)!;
  const b = room.bbox;
  const x0 = b.x0 + C.downlightInset;
  const x1 = b.x1 - C.downlightInset;
  const y0 = b.y0 + C.downlightInset;
  const y1 = b.y1 - C.downlightInset;
  const nx = Math.max(1, Math.round(Math.max(0, x1 - x0) / C.downlightSpacing) + 1);
  const ny = Math.max(1, Math.round(Math.max(0, y1 - y0) / C.downlightSpacing) + 1);
  const pts: Vec2[] = [];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const p = { x: nx === 1 ? (b.x0 + b.x1) / 2 : x0 + ((x1 - x0) * i) / (nx - 1), y: ny === 1 ? (b.y0 + b.y1) / 2 : y0 + ((y1 - y0) * j) / (ny - 1) };
      if (!pointInPoly(p, room.poly)) continue;
      if (distToRing(p, room.poly.outer) < C.downlightInset * 0.7) continue;
      if (plan.columns.some((c) => pointInRing(p, c.ring))) continue;
      pts.push(p);
    }
  }
  return pts;
}

export function buildCeiling(plan: PlanModel, materials: MaterialLibrary): CeilingBuild {
  const H = CONFIG.heights.ceiling;
  const mb = new MeshBuilder();
  const downlights = new Map<string, Vec2[]>();
  for (const room of plan.rooms) {
    if (room.exterior) continue;
    mb.get('ceiling').hpoly(room.poly, H, false);
    downlights.set(room.id, downlightGrid(plan, room.id));
  }
  const group = new THREE.Group();
  group.name = 'ceiling';
  group.add(mb.build(materials, 'ceiling', { castShadow: false, receiveShadow: true }));

  // Instanced recessed fixtures: a thin trim ring and a slightly recessed lens.
  const all = [...downlights.values()].flat();
  if (all.length) {
    const r = CONFIG.ceiling.downlightRadius;
    const trimGeo = new THREE.CylinderGeometry(r, r, 0.006, 28);
    const lensGeo = new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.004, 28);
    const trim = new THREE.InstancedMesh(trimGeo, materials.get('downlightTrim'), all.length);
    trim.name = 'downlight-trims';
    const m = new THREE.Matrix4();
    const byZone = new Map<string, Vec2[]>();
    all.forEach((p, i) => {
      m.makeTranslation(world(p, H - 0.003));
      trim.setMatrixAt(i, m);
      const z = zoneAt(plan, p)?.zone.id ?? '';
      byZone.set(z, [...(byZone.get(z) ?? []), p]);
    });
    trim.instanceMatrix.needsUpdate = true;
    trim.receiveShadow = true;
    group.add(trim);
    for (const [zone, pts] of byZone) {
      const lens = new THREE.InstancedMesh(lensGeo, materials.forZone('downlightLens', zone || null), pts.length);
      lens.name = `downlight-lenses:${zone || 'none'}`;
      pts.forEach((p, i) => {
        lens.setMatrixAt(i, m.makeTranslation(world(p, H - 0.0065)));
      });
      lens.instanceMatrix.needsUpdate = true;
      group.add(lens);
    }
  }
  return { group, downlights };
}
