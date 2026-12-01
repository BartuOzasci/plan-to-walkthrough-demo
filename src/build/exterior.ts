/**
 * Exterior: floor and roof slabs (slab edges on the facade), the lower floors of the building,
 * the balcony slab with its curb and frameless glass railing, and the ground.
 */
import type * as THREE from 'three';
import { CONFIG } from '../config';
import { add, dist, normalize, type Poly, perpRight, pointInPoly, scale, sub, type Vec2 } from '../plan/geom';
import type { PlanModel } from '../plan/model';
import type { MaterialLibrary } from './materials';
import { type GeoBucket, MeshBuilder } from './meshkit';

export interface ExteriorBuild {
  group: THREE.Group;
  /** Roof slab: hidden in the dollhouse view. */
  roof: THREE.Group;
}

/** Prism sides only where they face away from the building envelope. */
function outerSides(bucket: GeoBucket, poly: Poly, z0: number, z1: number, envelope: Poly[]): void {
  const ring = poly.outer;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const n = perpRight(normalize(sub(b, a)));
    const probe = add(scale(add(a, b), 0.5), scale(n, 0.01));
    if (envelope.some((e) => pointInPoly(probe, e))) continue;
    bucket.quad(a, b, z0, z1, n);
  }
}

export function buildExterior(plan: PlanModel, materials: MaterialLibrary): ExteriorBuild {
  const H = CONFIG.heights;
  const Bc = CONFIG.balcony;
  const mb = new MeshBuilder();
  const roofMb = new MeshBuilder();

  for (const p of plan.envelope) {
    // Floor slab edge and the lower floors.
    mb.get('slabEdge').prism(p.outer, -H.floorSlab, 0, { top: false, bottom: false });
    mb.get('facade').prism(p.outer, -H.floorElevation, -H.floorSlab, { top: false, bottom: false });
    // Roof slab.
    // Closed with a soffit: shadow maps render back faces, so an open slab would let the sun in.
    // The soffit sits just above the ceiling planes; at the same height the two would z-fight.
    roofMb.get('slabEdge').prism(p.outer, H.ceiling, H.ceiling + H.roofSlab, { top: true, bottom: false });
    roofMb.get('slabEdge').hpoly(p, H.ceiling + 0.01, false);
  }

  const b = plan.balcony;
  if (b) {
    const deckZ = -Bc.floorDrop;
    const slabBottom = deckZ - Bc.slabThickness;
    const curbTop = deckZ + Bc.curbHeight;
    // Slab: outer edge faces and soffit.
    outerSides(mb.get('slabEdge'), b.slab, slabBottom, curbTop, plan.envelope);
    mb.get('slabEdge').hpoly(b.slab, slabBottom, false);
    // Curb (parapet strip): top and the faces towards the deck.
    for (const p of b.parapet) {
      mb.get('facade').hpoly(p, curbTop, true);
      const ring = p.outer;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const c = ring[(i + 1) % ring.length];
        const n = perpRight(normalize(sub(c, a)));
        const probe = add(scale(add(a, c), 0.5), scale(n, 0.01));
        if (pointInPoly(probe, b.deck)) mb.get('facade').quad(a, c, deckZ, curbTop, n);
      }
    }
    // Frameless glass railing panels + stainless handrail along the parapet centre line.
    const path = b.railPath;
    const railTop = deckZ + Bc.railingHeight;
    const hr = Bc.handrailSize;
    const gt = Bc.railingGlassThickness;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const c = path[i + 1];
      const L = dist(a, c);
      if (L < 0.05) continue;
      const u = normalize(sub(c, a));
      const v = perpRight(u);
      const panels = Math.max(1, Math.ceil(L / 1.25));
      const gap = 0.012;
      const pl = (L - gap * (panels + 1)) / panels;
      for (let k = 0; k < panels; k++) {
        const s0 = gap + k * (pl + gap);
        mb.get('railingGlass').obox(a, u, v, [s0, s0 + pl], [-gt / 2, gt / 2], [curbTop + 0.01, railTop - hr - 0.005]);
      }
      // Handrail: extend half a profile at inner corners so the corners close.
      const startExt = i > 0 ? hr / 2 : 0;
      const endExt = i < path.length - 2 ? hr / 2 : 0;
      mb.get('stainless').obox(a, u, v, [-startExt, L + endExt], [-hr / 2, hr / 2], [railTop - hr, railTop]);
      // Glass clamps every panel edge.
      for (let k = 0; k <= panels; k++) {
        const s = gap / 2 + k * (pl + gap);
        mb.get('stainless').obox(a, u, v, [s - 0.025, s + 0.025], [-gt / 2 - 0.008, gt / 2 + 0.008], [curbTop, curbTop + 0.06]);
      }
    }
  }

  // Ground with a pavement apron around the building.
  const gz = -H.floorElevation;
  const bb = plan.bounds;
  const apron = 3;
  const pave: Poly = {
    outer: [
      { x: bb.x0 - apron, y: bb.y0 - apron - 2 },
      { x: bb.x1 + apron, y: bb.y0 - apron - 2 },
      { x: bb.x1 + apron, y: bb.y1 + apron },
      { x: bb.x0 - apron, y: bb.y1 + apron },
    ],
    holes: [],
  };
  mb.get('pavement').hpoly(pave, gz + 0.01, true);
  // Large enough to carry the distant city (CONFIG.sky.city).
  const size = 2 * (CONFIG.sky.city.outerRadius + CONFIG.sky.city.maxWidth + 40);
  const c: Vec2 = { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 };
  const ground: Poly = {
    outer: [
      { x: c.x - size / 2, y: c.y - size / 2 },
      { x: c.x + size / 2, y: c.y - size / 2 },
      { x: c.x + size / 2, y: c.y + size / 2 },
      { x: c.x - size / 2, y: c.y + size / 2 },
    ],
    holes: [],
  };
  mb.get('ground').hpoly(ground, gz, true);

  const group = mb.build(materials, 'exterior', { castShadow: true, receiveShadow: true, clipped: false });
  for (const m of group.children) if (m.name.endsWith(':ground') || m.name.endsWith(':pavement')) m.castShadow = false;
  const roof = roofMb.build(materials, 'roof', { castShadow: true, receiveShadow: true, clipped: false });
  return { group, roof };
}
