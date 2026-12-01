/**
 * Minimap (M cycles corner → large → off), drawn from the DXF linework itself: walls and their
 * hatch, windows, doors, furniture, balcony and the structural axes with their bubble labels.
 * Overlays: room names with their teleport keys, lit rooms, the player dot and view cone,
 * and the north arrow. The static layer is cached; only the player is redrawn per frame.
 * In the large map, clicking a room teleports there (when the cursor is free).
 */
import { CONFIG } from '../config';
import { entityLinework, type DxfEntity } from '../dxf/entities';
import { pointInPoly, type Vec2 } from '../plan/geom';
import type { PlanModel, Room } from '../plan/model';

export type MinimapMode = 'corner' | 'large' | 'off';
type LayerRole = (typeof CONFIG.minimap.layers)[number];

export interface MinimapOptions {
  /** Teleport to a room (DXF label order index, 1-based). */
  onPickRoom: (room: Room) => void;
}

export class Minimap {
  readonly el: HTMLElement;
  mode: MinimapMode = CONFIG.minimap.startMode;
  private readonly canvas: HTMLCanvasElement;
  private readonly title: HTMLElement;
  private readonly staticCanvas = document.createElement('canvas');
  private readonly lines: { role: LayerRole; paths: Vec2[][] }[] = [];
  private readonly bounds: { x0: number; y0: number; x1: number; y1: number };
  private visible = false;
  private dirty = true;
  private lit = new Set<string>();
  private hover: Room | null = null;
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private readonly player = { x: 0, y: 0, dx: 0, dy: 1, fov: 1.2 };

  constructor(
    private readonly plan: PlanModel,
    entities: DxfEntity[],
    private readonly opts: MinimapOptions,
  ) {
    // Linework per role from the DXF layers.
    const roleOf = new Map<string, LayerRole>();
    for (const role of CONFIG.minimap.layers) for (const l of CONFIG.dxf.layers[role]) roleOf.set(l.toUpperCase(), role);
    const byRole = new Map<LayerRole, Vec2[][]>();
    for (const e of entities) {
      const role = roleOf.get(e.layer.toUpperCase());
      if (!role || e.kind === 'text' || e.kind === 'dimension' || e.kind === 'unsupported') continue;
      const list = byRole.get(role) ?? [];
      list.push(...entityLinework(e, 8));
      byRole.set(role, list);
    }
    for (const role of CONFIG.minimap.layers) {
      const paths = byRole.get(role);
      if (paths?.length) this.lines.push({ role, paths });
    }
    // Bounds: everything drawn (axes and their bubbles included).
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const { paths } of this.lines)
      for (const path of paths)
        for (const p of path) {
          x0 = Math.min(x0, p.x);
          y0 = Math.min(y0, p.y);
          x1 = Math.max(x1, p.x);
          y1 = Math.max(y1, p.y);
        }
    if (!Number.isFinite(x0)) ({ x0, y0, x1, y1 } = plan.bounds);
    this.bounds = { x0, y0, x1, y1 };

    const el = document.createElement('div');
    el.className = 'minimap';
    el.innerHTML = `<div class="minimap-title"></div><canvas></canvas>`;
    document.body.appendChild(el);
    this.el = el;
    this.canvas = el.querySelector('canvas') as HTMLCanvasElement;
    this.title = el.querySelector('.minimap-title') as HTMLElement;
    this.canvas.addEventListener('pointermove', (e) => this.onMove(e));
    this.canvas.addEventListener('pointerleave', () => this.setHover(null));
    this.canvas.addEventListener('click', (e) => this.onClick(e));
    window.addEventListener('resize', () => (this.dirty = true));
    this.apply();
  }

  /** M: corner → large → off → corner. */
  cycle(): MinimapMode {
    this.mode = this.mode === 'corner' ? 'large' : this.mode === 'large' ? 'off' : 'corner';
    this.apply();
    return this.mode;
  }

  setMode(mode: MinimapMode): void {
    this.mode = mode;
    this.apply();
  }

  /** Shown at all (walk mode shows the corner map; the large map shows in every mode). */
  setContext(walking: boolean): void {
    const v = this.mode === 'large' || (walking && this.mode === 'corner');
    if (v === this.visible) return;
    this.visible = v;
    this.apply();
  }

  /** Rooms whose lights are on. */
  setLit(roomIds: Iterable<string>): void {
    const next = new Set(roomIds);
    if (next.size === this.lit.size && [...next].every((r) => this.lit.has(r))) return;
    this.lit = next;
    this.dirty = true;
  }

  private apply(): void {
    const show = this.mode === 'large' || (this.visible && this.mode === 'corner');
    this.el.dataset.mode = this.mode;
    this.el.style.display = show ? '' : 'none';
    this.title.innerHTML =
      this.mode === 'large'
        ? `${this.plan.title} <span class="dim">· click a room or press its number to go there · <kbd>M</kbd> close</span>`
        : `<kbd>M</kbd> map <span class="dim">· <kbd>1</kbd>–<kbd>${Math.min(9, this.plan.rooms.length)}</kbd> rooms</span>`;
    this.dirty = true;
  }

  // ---- drawing ---------------------------------------------------------------------------------

  private layout(): void {
    const M = CONFIG.minimap;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.mode === 'large') {
      this.w = Math.round(window.innerWidth * M.largeFraction);
      this.h = Math.round(window.innerHeight * M.largeFraction) - 30;
    } else {
      this.w = M.cornerWidth;
      this.h = M.cornerHeight;
    }
    for (const c of [this.canvas, this.staticCanvas]) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    const b = this.bounds;
    const pad = M.padding;
    this.scale = Math.min((this.w - 2 * pad) / (b.x1 - b.x0), (this.h - 2 * pad) / (b.y1 - b.y0));
    this.ox = (this.w - (b.x1 - b.x0) * this.scale) / 2 - b.x0 * this.scale;
    this.oy = (this.h + (b.y1 - b.y0) * this.scale) / 2 + b.y0 * this.scale;
  }

  /** Plan → canvas (CSS px). */
  private px(p: Vec2): [number, number] {
    return [this.ox + p.x * this.scale, this.oy - p.y * this.scale];
  }

  /** Canvas (CSS px) → plan. */
  private plan2(x: number, y: number): Vec2 {
    return { x: (x - this.ox) / this.scale, y: (this.oy - y) / this.scale };
  }

  private drawStatic(): void {
    const M = CONFIG.minimap;
    const C = M.colors;
    this.layout();
    const g = this.staticCanvas.getContext('2d');
    if (!g) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    const large = this.mode === 'large';
    const k = large ? 1.4 : 1;

    // Room fills: lit rooms warm, hovered room highlighted.
    for (const room of this.plan.rooms) {
      const fill = this.hover === room ? C.roomHover : this.lit.has(room.id) ? C.roomLit : null;
      if (!fill) continue;
      g.beginPath();
      for (const ring of [room.poly.outer, ...room.poly.holes]) {
        ring.forEach((p, i) => {
          const [x, y] = this.px(p);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        });
        g.closePath();
      }
      g.fillStyle = fill;
      g.fill('evenodd');
    }

    // DXF linework.
    const width: Record<LayerRole, number> = { walls: 1.3, wallHatch: 0.6, windows: 1.1, doors: 1, furniture: 0.7, balcony: 1, axes: 0.7 };
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const { role, paths } of this.lines) {
      g.strokeStyle = C[role];
      g.lineWidth = width[role] * k;
      g.setLineDash(role === 'axes' ? [6 * k, 3 * k, 1.5 * k, 3 * k] : []);
      g.beginPath();
      for (const path of paths) {
        path.forEach((p, i) => {
          const [x, y] = this.px(p);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        });
      }
      g.stroke();
    }
    g.setLineDash([]);

    // Axis labels in their bubbles.
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const a of this.plan.axes) {
      if (!a.label || !a.bubble) continue;
      const [x, y] = this.px(a.bubble.center);
      g.font = `600 ${Math.max(8, Math.min(13, a.bubble.radius * this.scale * 1.2))}px system-ui, sans-serif`;
      g.fillStyle = 'rgba(255, 140, 140, 0.9)';
      g.fillText(a.label, x, y + 0.5);
    }

    // Room names with their teleport key.
    for (const room of this.plan.rooms) {
      const [x, y] = this.px(room.labelPos);
      const name = large ? room.name : room.name.replace(/ODASI\s*/i, '').trim();
      g.font = `600 ${large ? 14 : 9.5}px system-ui, sans-serif`;
      const tw = g.measureText(name).width;
      const key = room.index <= 9 ? String(room.index) : '';
      const kw = key ? (large ? 18 : 12) : 0;
      const total = tw + (key ? kw + 4 : 0);
      let cx = x - total / 2;
      if (key) {
        g.fillStyle = 'rgba(255, 255, 255, 0.14)';
        g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        g.lineWidth = 1;
        const kh = large ? 18 : 12;
        g.beginPath();
        g.roundRect(cx, y - kh / 2, kw, kh, 3);
        g.fill();
        g.stroke();
        g.fillStyle = C.text;
        g.font = `700 ${large ? 11 : 8}px system-ui, sans-serif`;
        g.fillText(key, cx + kw / 2, y + 0.5);
        cx += kw + 4;
      }
      g.font = `600 ${large ? 14 : 9.5}px system-ui, sans-serif`;
      g.textAlign = 'left';
      g.fillStyle = C.text;
      g.fillText(name, cx, y + 0.5);
      g.textAlign = 'center';
      if (large && room.areaTextRaw) {
        g.font = '500 11px system-ui, sans-serif';
        g.fillStyle = C.muted;
        g.fillText(room.areaTextRaw, x, y + 15);
      }
    }

    // North arrow (from the DXF), top-right corner.
    const n = this.plan.north;
    const r = large ? 16 : 10;
    const ax = this.w - r - 8;
    const ay = r + 8;
    g.save();
    g.translate(ax, ay);
    g.rotate(Math.atan2(n.x, n.y));
    g.fillStyle = C.text;
    g.beginPath();
    g.moveTo(0, -r);
    g.lineTo(r * 0.45, r * 0.6);
    g.lineTo(0, r * 0.3);
    g.lineTo(-r * 0.45, r * 0.6);
    g.closePath();
    g.fill();
    g.restore();
    g.font = `700 ${large ? 11 : 8}px system-ui, sans-serif`;
    g.fillStyle = C.muted;
    g.fillText(CONFIG.classify.northLetters[0] ?? 'N', ax, ay + r + 7);
    this.dirty = false;
  }

  /** Per frame: player position (world feet) and view direction (world). */
  update(feet: { x: number; z: number }, dir: { x: number; z: number }, fovRad: number): void {
    if (this.el.style.display === 'none') return;
    if (this.dirty) this.drawStatic();
    this.player.x = feet.x;
    this.player.y = -feet.z;
    const len = Math.hypot(dir.x, dir.z) || 1;
    this.player.dx = dir.x / len;
    this.player.dy = -dir.z / len;
    this.player.fov = fovRad;
    const g = this.canvas.getContext('2d');
    if (!g) return;
    const C = CONFIG.minimap.colors;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.fillStyle = C.background;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.staticCanvas, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const [x, y] = this.px(this.player);
    // View cone (screen y points down: plan +y is up).
    const ang = Math.atan2(-this.player.dy, this.player.dx);
    const reach = Math.max(28, 2.5 * this.scale);
    const grad = g.createRadialGradient(x, y, 0, x, y, reach);
    grad.addColorStop(0, C.cone);
    grad.addColorStop(1, 'rgba(255, 122, 26, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x, y);
    g.arc(x, y, reach, ang - this.player.fov / 2, ang + this.player.fov / 2);
    g.closePath();
    g.fill();
    g.fillStyle = C.player;
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, y, this.mode === 'large' ? 6 : 4.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  // ---- input -------------------------------------------------------------------------------------

  private roomAtEvent(e: MouseEvent): Room | null {
    const r = this.canvas.getBoundingClientRect();
    const p = this.plan2(e.clientX - r.left, e.clientY - r.top);
    return this.plan.rooms.find((room) => !room.exterior && pointInPoly(p, room.poly)) ?? this.plan.rooms.find((room) => pointInPoly(p, room.poly)) ?? null;
  }

  private setHover(room: Room | null): void {
    if (room === this.hover) return;
    this.hover = room;
    this.canvas.style.cursor = room ? 'pointer' : '';
    this.dirty = true;
  }

  private onMove(e: PointerEvent): void {
    if (this.mode !== 'large') return;
    this.setHover(this.roomAtEvent(e));
  }

  private onClick(e: MouseEvent): void {
    if (this.mode === 'corner') {
      this.setMode('large');
      return;
    }
    const room = this.roomAtEvent(e);
    if (room) {
      this.setMode('corner');
      this.opts.onPickRoom(room);
    }
  }
}
