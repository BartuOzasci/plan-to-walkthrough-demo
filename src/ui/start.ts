import { CONFIG } from '../config';

/**
 * Start / pause screen: title, controls list and the entry buttons.
 */
export interface StartScreenOptions {
  title: string;
  subtitle: string;
  validation: { ok: number; warn: number; missing: number; extra: number };
  /** What the validation compares with (badge text). */
  validationLabel: string;
  /** Other drawings to open (file in /public, label). */
  samples: { file: string; label: string; current: boolean }[];
  onWalk: () => void;
  onDollhouse: () => void;
  onValidation: () => void;
}

const CONTROLS: [string, string][] = [
  ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / <kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd>', 'Move'],
  [{ mouse: 'Move the mouse', drag: 'Drag (left button)', pointerlock: 'Mouse (captured)' }[CONFIG.player.lookMode], 'Look around (screen edge: keep turning)'],
  ['<kbd>Shift</kbd>', 'Run'],
  ['<kbd>Space</kbd>', 'Jump (fly: up)'],
  ['<kbd>E</kbd>', 'Open / close a door, wardrobe, fridge'],
  ['<kbd>L</kbd>', 'Room lights on / off'],
  ['<kbd>T</kbd> / <kbd>Shift</kbd>+<kbd>T</kbd>', 'Time of day +1 h / −1 h'],
  ['<kbd>F</kbd>', 'Fly / noclip (<kbd>C</kbd> down)'],
  ['<kbd>O</kbd>', 'Dollhouse view ↔ walk'],
  ['<kbd>M</kbd>', 'Minimap: corner → large → off'],
  ['<kbd>1</kbd> … <kbd>9</kbd>', 'Teleport to a room (DXF label order)'],
  ['<kbd>V</kbd>', 'Validation table'],
  ['<kbd>Esc</kbd>', 'Pause, free the mouse'],
];

function samplesHtml(samples: StartScreenOptions['samples']): string {
  if (samples.length < 2) return '';
  const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
  const links = samples
    .map((s) => (s.current ? `<span class="sample current">${esc(s.label)}</span>` : `<a class="sample" href="?dxf=${encodeURIComponent(s.file)}">${esc(s.label)}</a>`))
    .join('');
  return `<div class="samples"><span class="samples-title">Sample plans</span>${links}</div>`;
}

export class StartScreen {
  readonly el: HTMLElement;
  private readonly primary: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly eyebrow: HTMLElement;

  constructor(opts: StartScreenOptions) {
    const el = document.createElement('div');
    el.className = 'start';
    const v = opts.validation;
    el.innerHTML = `
      <div class="start-card" role="dialog" aria-modal="true">
        <div class="eyebrow"></div>
        <h1></h1>
        <p class="sub"></p>
        <div class="start-actions">
          <button class="primary"></button>
          <button class="secondary">Dollhouse view <kbd>O</kbd></button>
        </div>
        <div class="controls">${CONTROLS.map(([k, d]) => `<div class="k">${k}</div><div class="d">${d}</div>`).join('')}</div>
        <div class="note" hidden></div>
        <button class="validation-link"><span class="st-ok">✓ ${v.ok}</span> <span class="st-warn">⚠ ${v.warn}</span> <span class="st-missing">✗ ${v.missing}</span> <span class="st-extra">+ ${v.extra}</span> ${opts.validationLabel} — validation table <kbd>V</kbd></button>${samplesHtml(opts.samples)}
      </div>`;
    (el.querySelector('h1') as HTMLElement).textContent = opts.title;
    (el.querySelector('.sub') as HTMLElement).textContent = opts.subtitle;
    this.eyebrow = el.querySelector('.eyebrow') as HTMLElement;
    this.primary = el.querySelector('.primary') as HTMLButtonElement;
    this.note = el.querySelector('.note') as HTMLElement;
    this.primary.addEventListener('click', (e) => {
      e.stopPropagation();
      opts.onWalk();
    });
    (el.querySelector('.secondary') as HTMLElement).addEventListener('click', (e) => {
      e.stopPropagation();
      opts.onDollhouse();
    });
    (el.querySelector('.validation-link') as HTMLElement).addEventListener('click', (e) => {
      e.stopPropagation();
      opts.onValidation();
    });
    // Clicking the dimmed background also enters (the brief: "click to enter").
    el.addEventListener('click', (e) => {
      if (e.target === el) opts.onWalk();
    });
    document.body.appendChild(el);
    this.el = el;
    this.show('intro');
  }

  show(kind: 'intro' | 'paused', note?: string): void {
    this.eyebrow.textContent = kind === 'intro' ? 'DXF → 3D walkthrough' : 'Paused';
    this.primary.textContent = kind === 'intro' ? 'Click to walk in' : 'Click to resume';
    this.note.hidden = !note;
    this.note.textContent = note ?? '';
    this.el.classList.remove('hidden');
  }

  hide(): void {
    this.el.classList.add('hidden');
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }
}
