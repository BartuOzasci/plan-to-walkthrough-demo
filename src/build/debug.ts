/**
 * Debug layers for the dollhouse view: unclassified DXF entities as red lines (always on top),
 * the original 2D linework per layer, and CSS labels for rooms and openings.
 */
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { CONFIG } from '../config';
import { type DxfEntity, entityLinework } from '../dxf/entities';
import { fmt, type Vec2 } from '../plan/geom';
import type { Opening, PlanModel } from '../plan/model';
import { world } from './meshkit';

function segmentsGeometry(lines: Vec2[][], y: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const l of lines) {
    for (let i = 0; i < l.length - 1; i++) pos.push(l[i].x, y, -l[i].y, l[i + 1].x, y, -l[i + 1].y);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export interface DebugBuild {
  /** Red lines for every unclassified / unmatched entity. */
  unclassified: THREE.Group;
  /** Original DXF linework, one child per layer (name = layer). */
  linework: THREE.Group;
  roomLabels: THREE.Group;
  openingLabels: THREE.Group;
}

function label(html: string, className: string): CSS2DObject {
  const div = document.createElement('div');
  div.className = className;
  div.innerHTML = html;
  const obj = new CSS2DObject(div);
  obj.center.set(0.5, 0.5);
  return obj;
}

const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

function openingTag(o: Opening): string {
  if (o.kind === 'window') return `${o.id} · window ${fmt(o.gap.width)} m${o.frosted ? ' · frosted' : ''}`;
  if (o.kind === 'door') return `${o.id} · ${o.doorType} door ${fmt(o.width)} m`;
  return `${o.id} · passage ${fmt(o.gap.width)} m`;
}

export function buildDebug(plan: PlanModel, entities: DxfEntity[]): DebugBuild {
  const seg = CONFIG.dxf.arcSegmentsPerQuarter;

  // Unclassified: red, drawn on top of everything.
  const unclassified = new THREE.Group();
  unclassified.name = 'debug-unclassified';
  if (plan.unclassified.length) {
    const lines = plan.unclassified.flatMap((u) => entityLinework(u.entity, seg));
    const mat = new THREE.LineBasicMaterial({ color: CONFIG.debug.unclassifiedColor, depthTest: false, transparent: true, opacity: 0.95 });
    const ls = new THREE.LineSegments(segmentsGeometry(lines, 0.03), mat);
    ls.renderOrder = 10;
    unclassified.add(ls);
    for (const u of plan.unclassified) {
      const lw = entityLinework(u.entity, seg)[0];
      if (!lw?.length) continue;
      const tag = label(`⚠ ${escapeHtml(u.entity.dxfType)} ${escapeHtml(u.entity.handle)} — ${escapeHtml(u.reason)}`, 'lbl lbl-error');
      tag.position.copy(world(lw[0], 0.35));
      unclassified.add(tag);
    }
  }

  // Original linework per layer (dimensions skipped — their geometry lives in anonymous blocks).
  const linework = new THREE.Group();
  linework.name = 'debug-linework';
  const byLayer = new Map<string, Vec2[][]>();
  for (const e of entities) {
    if (e.kind === 'dimension') continue;
    const list = byLayer.get(e.layer) ?? [];
    list.push(...entityLinework(e, seg));
    byLayer.set(e.layer, list);
  }
  for (const [layer, lines] of byLayer) {
    const color = CONFIG.debug.layerColors[layer] ?? '#666666';
    const ls = new THREE.LineSegments(segmentsGeometry(lines, CONFIG.debug.overlayHeight), new THREE.LineBasicMaterial({ color }));
    ls.name = layer;
    ls.renderOrder = 2;
    linework.add(ls);
  }

  // Room labels: DXF name + DXF area text.
  const roomLabels = new THREE.Group();
  roomLabels.name = 'debug-room-labels';
  for (const r of plan.rooms) {
    const area = r.areaTextRaw ?? `${fmt(r.area)} m²`;
    const zones = r.zones.length > 1 ? `<small>${r.zones.map((z) => escapeHtml(z.label)).join(' · ')}</small>` : '';
    const tag = label(`<b>${r.index}</b> ${escapeHtml(r.name)}<span>${escapeHtml(area)}</span>${zones}`, 'lbl lbl-room');
    tag.position.copy(world(r.labelPos, r.exterior ? 0.4 : 0.6));
    roomLabels.add(tag);
  }

  // Opening labels.
  const openingLabels = new THREE.Group();
  openingLabels.name = 'debug-opening-labels';
  for (const o of plan.openings) {
    const tag = label(escapeHtml(openingTag(o)), `lbl lbl-opening lbl-${o.kind}`);
    tag.position.copy(world(o.gap.center, o.kind === 'window' ? 1.05 : 1.25));
    openingLabels.add(tag);
  }

  return { unclassified, linework, roomLabels, openingLabels };
}
