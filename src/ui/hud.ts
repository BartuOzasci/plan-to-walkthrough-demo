/**
 * HUD. Walk mode: current room (DXF name + DXF area text), crosshair with the interaction
 * prompt, movement status. Dollhouse mode: plan title, validation badge, view info and keys.
 * FPS is always shown, plus short toasts (room lights switched…).
 */
export type HudMode = 'walk' | 'dollhouse' | 'hidden';

export class Hud {
  private readonly root: HTMLElement;
  private readonly card: HTMLElement;
  private readonly roomEl: HTMLElement;
  private readonly roomName: HTMLElement;
  private readonly roomArea: HTMLElement;
  private readonly cross: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly modeEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private toastLeft = 0;
  private stats: string | null = null;
  private fpsText = '— fps';
  private frames = 0;
  private acc = 0;
  private lastRoom = '';
  private lastPrompt: string | null = null;
  private lastStatus = '';

  constructor(title: string, subtitle: string, roomCount = 6) {
    const maxKey = Math.max(1, Math.min(9, roomCount));
    const root = document.createElement('div');
    root.className = 'hud-root';
    root.innerHTML = `
      <div class="hud">
        <div class="hud-title"></div>
        <div class="hud-sub"></div>
        <button class="badge" title="Validation table (V)"></button>
        <div class="hud-row"><span class="mode"></span></div>
        <div class="hud-keys"><kbd>O</kbd> walk in <kbd>R</kbd> reset view <kbd>V</kbd> validation <kbd>T</kbd> time <kbd>M</kbd> map <kbd>1</kbd>–<kbd>${maxKey}</kbd> walk into a room <span class="dim">· drag orbit · right-drag pan · wheel zoom</span></div>
      </div>
      <div class="hud-room"><div class="room-name"></div><div class="room-area"></div></div>
      <div class="hud-cross"><div class="dot"></div><div class="prompt"></div></div>
      <div class="hud-status"><span class="status"></span><span class="hint"><kbd>E</kbd> door <kbd>L</kbd> lights <kbd>T</kbd> time <kbd>M</kbd> map <kbd>1</kbd>–<kbd>${maxKey}</kbd> rooms <kbd>F</kbd> fly <kbd>O</kbd> dollhouse <kbd>Esc</kbd> pause</span></div>
      <div class="hud-toast"></div>
      <div class="hud-fps">— fps</div>`;
    (root.querySelector('.hud-title') as HTMLElement).textContent = title;
    (root.querySelector('.hud-sub') as HTMLElement).textContent = subtitle;
    document.body.appendChild(root);
    this.root = root;
    this.card = root.querySelector('.hud') as HTMLElement;
    this.roomEl = root.querySelector('.hud-room') as HTMLElement;
    this.roomName = root.querySelector('.room-name') as HTMLElement;
    this.roomArea = root.querySelector('.room-area') as HTMLElement;
    this.cross = root.querySelector('.hud-cross') as HTMLElement;
    this.promptEl = root.querySelector('.prompt') as HTMLElement;
    this.statusEl = root.querySelector('.status') as HTMLElement;
    this.fpsEl = root.querySelector('.hud-fps') as HTMLElement;
    this.modeEl = root.querySelector('.mode') as HTMLElement;
    this.toastEl = root.querySelector('.hud-toast') as HTMLElement;
    this.setMode('hidden');
    this.setRoom(null, null);
  }

  setMode(mode: HudMode): void {
    this.root.dataset.mode = mode;
  }

  /** Dollhouse info line. */
  setInfo(text: string): void {
    this.modeEl.textContent = text;
  }

  setRoom(name: string | null, area: string | null): void {
    const key = `${name}|${area}`;
    if (key === this.lastRoom) return;
    this.lastRoom = key;
    this.roomEl.classList.toggle('empty', !name);
    this.roomName.textContent = name ?? '';
    this.roomArea.textContent = area ?? '';
  }

  setPrompt(text: string | null): void {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    this.cross.classList.toggle('has-prompt', !!text);
    this.promptEl.innerHTML = text ? `<kbd>E</kbd> ${text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c)}` : '';
  }

  setStatus(text: string): void {
    if (text === this.lastStatus) return;
    this.lastStatus = text;
    this.statusEl.textContent = text;
  }

  /** Validation summary badge; clicking it calls `onClick`. */
  setValidation(totals: { ok: number; warn: number; missing: number; extra: number }, onClick: () => void, label = 'vs. reference facts'): void {
    const b = this.card.querySelector('.badge') as HTMLButtonElement;
    const clean = totals.warn + totals.missing + totals.extra === 0;
    b.classList.toggle('clean', clean);
    b.innerHTML = `<span class="st-ok">✓ ${totals.ok}</span> <span class="st-warn">⚠ ${totals.warn}</span> <span class="st-missing">✗ ${totals.missing}</span> <span class="st-extra">+ ${totals.extra}</span> <span class="badge-label">${label} — open table <kbd>V</kbd></span>`;
    b.onclick = onClick;
  }

  /** Extra render statistics after the fps (null = fps only). */
  setStats(text: string | null): void {
    this.stats = text;
    this.fpsEl.textContent = text ? `${this.fpsText} · ${text}` : this.fpsText;
  }

  /** Short message in the middle of the screen. */
  toast(text: string, seconds = 1.6): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastLeft = seconds;
  }

  tick(dt: number): void {
    if (this.toastLeft > 0) {
      this.toastLeft -= dt;
      if (this.toastLeft <= 0) this.toastEl.classList.remove('show');
    }
    this.frames++;
    this.acc += dt;
    if (this.acc >= 0.5) {
      this.fpsText = `${Math.round(this.frames / this.acc)} fps`;
      this.fpsEl.textContent = this.stats ? `${this.fpsText} · ${this.stats}` : this.fpsText;
      this.frames = 0;
      this.acc = 0;
    }
  }
}
