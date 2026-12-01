/**
 * Assembles all builders into one scene graph and manages the dollhouse state
 * (walls cut, ceiling + roof hidden, poché caps shown).
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { DxfEntity } from '../dxf/entities';
import type { PlanModel } from '../plan/model';
import { buildCeiling, type CeilingBuild } from './ceiling';
import { buildDebug, type DebugBuild } from './debug';
import { buildExterior, type ExteriorBuild } from './exterior';
import { buildFloors } from './floors';
import { buildFurniture, type FurnitureBuild } from './furniture';
import { modelSwapCount } from './furniture/models';
import type { MaterialLibrary } from './materials';
import { buildOpenings, type Door, type OpeningsBuild } from './openings';
import { Walls } from './walls';

export type OverlayName = 'roomLabels' | 'openingLabels' | 'unclassified';

export class Building {
  readonly root = new THREE.Group();
  readonly walls: Walls;
  readonly openings: OpeningsBuild;
  readonly floors: THREE.Group;
  readonly ceiling: CeilingBuild;
  readonly exterior: ExteriorBuild;
  readonly furniture: FurnitureBuild;
  readonly debug: DebugBuild;
  readonly stats: { meshes: number; triangles: number; buildMs: number };
  private dollhouse = false;
  private cutHeight = CONFIG.view.dollhouseCut;
  /** Temporary cut height used while the camera flies between views. */
  private cutPreview: number | null = null;
  private ceilingVisible = true;
  /** Something that casts shadows changed (cut, visibility, models). */
  private shadowDirty = true;
  private seenModelSwaps = 0;
  /** Overlay layers the user wants; they are only shown in the dollhouse view. */
  private readonly overlays: Record<OverlayName, boolean> = { roomLabels: true, openingLabels: false, unclassified: true };

  constructor(
    readonly plan: PlanModel,
    entities: DxfEntity[],
    private readonly materials: MaterialLibrary,
  ) {
    const t0 = performance.now();
    this.root.name = 'apartment';
    this.walls = new Walls(plan, materials);
    this.openings = buildOpenings(plan, materials);
    this.floors = buildFloors(plan, this.walls, materials);
    this.ceiling = buildCeiling(plan, materials);
    this.exterior = buildExterior(plan, materials);
    this.furniture = buildFurniture(plan, materials);
    this.debug = buildDebug(plan, entities);
    this.root.add(
      this.walls.group,
      this.walls.capGroup,
      this.openings.group,
      this.floors,
      this.ceiling.group,
      this.exterior.group,
      this.exterior.roof,
      this.furniture.group,
      this.debug.linework,
      this.debug.unclassified,
      this.debug.roomLabels,
      this.debug.openingLabels,
    );
    let meshes = 0;
    let triangles = 0;
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        meshes++;
        const g = o.geometry as THREE.BufferGeometry;
        const count = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        triangles += o instanceof THREE.InstancedMesh ? count * o.count : count;
      }
    });
    this.stats = { meshes, triangles: Math.round(triangles), buildMs: Math.round(performance.now() - t0) };
    this.applyState();
  }

  get isDollhouse(): boolean {
    return this.dollhouse;
  }
  get cut(): number {
    return this.cutHeight;
  }

  setDollhouse(on: boolean): void {
    this.dollhouse = on;
    this.applyState();
  }
  setCutHeight(h: number): void {
    this.cutHeight = Math.max(0.1, Math.min(CONFIG.heights.ceiling - 0.01, h));
    this.applyState();
  }
  setCeilingVisible(on: boolean): void {
    this.ceilingVisible = on;
    this.applyState();
  }
  /** Show the dollhouse cut at `h` without changing the user's cut height (null = stop). */
  previewCut(h: number | null): void {
    this.cutPreview = h === null ? null : Math.max(0.1, Math.min(CONFIG.heights.ceiling - 0.005, h));
    this.applyState();
  }
  overlay(name: OverlayName): boolean {
    return this.overlays[name];
  }
  setOverlay(name: OverlayName, on: boolean): void {
    this.overlays[name] = on;
    this.applyState();
  }

  private applyState(): void {
    this.shadowDirty = true;
    const cut = this.dollhouse ? (this.cutPreview ?? this.cutHeight) : null;
    this.materials.setCut(cut);
    this.walls.setCut(cut);
    const showTop = !this.dollhouse && this.ceilingVisible;
    this.ceiling.group.visible = showTop;
    this.exterior.roof.visible = showTop;
    // Labels and debug lines only make sense when looking into the cut plan.
    this.debug.roomLabels.visible = this.dollhouse && this.overlays.roomLabels;
    this.debug.openingLabels.visible = this.dollhouse && this.overlays.openingLabels;
    this.debug.unclassified.visible = this.dollhouse && this.overlays.unclassified;
  }

  setAllDoors(open: boolean): void {
    for (const d of this.openings.doors) d.setOpen(open);
  }

  /**
   * Static meshes the player collides with: walls, frames + glass, floors, ceiling, roof and the
   * exterior (balcony railing, slabs, ground). Baseboards, downlights and door leaves are
   * excluded (leaves are dynamic colliders).
   */
  collisionMeshes(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const take = (root: THREE.Object3D, skip: (m: THREE.Mesh) => boolean = () => false): void => {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !skip(o)) out.push(o);
      });
    };
    take(this.walls.group);
    take(this.openings.frames);
    take(this.floors, (m) => m.name.endsWith(':baseboard'));
    take(this.ceiling.group);
    take(this.exterior.group);
    // The roof too, so leaving noclip above the building lands on it.
    take(this.exterior.roof);
    return out;
  }

  /** Animate doors; returns true when shadow casters moved or changed this frame. */
  update(dt: number, doorBlocked?: (door: Door) => boolean): boolean {
    let moved = this.shadowDirty;
    this.shadowDirty = false;
    for (const d of this.openings.doors) {
      if (d.moving) moved = true;
      d.update(dt, doorBlocked);
    }
    for (const o of this.furniture.openables) {
      if (o.moving) moved = true;
      o.update(dt);
    }
    const swaps = modelSwapCount();
    if (swaps !== this.seenModelSwaps) {
      this.seenModelSwaps = swaps;
      moved = true;
    }
    return moved;
  }
}
