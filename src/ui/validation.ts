/**
 * On-screen validation panel: the same tables that are printed to the console.
 */
import { STATUS_ICON, type ValidationReport } from '../plan/validate';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

export class ValidationPanel {
  readonly el: HTMLElement;

  constructor(report: ValidationReport, extra: { title: string; source: string; layerRows: { layer: string; total: number; counts: Record<string, number> }[] }) {
    const t = report.totals;
    const el = document.createElement('aside');
    el.className = 'panel validation';
    const sections = report.sections
      .map(
        (s) => `
      <h3>${esc(s.title)}</h3>
      <table>
        <thead><tr><th></th><th>ID</th><th>Item</th><th>DXF</th><th>Facts</th><th>Δ</th><th>Note</th></tr></thead>
        <tbody>${s.rows
          .map(
            (r) =>
              `<tr class="st-${r.status}"><td class="ic">${STATUS_ICON[r.status]}</td><td>${esc(r.id)}</td><td>${esc(r.item)}</td><td>${esc(r.dxf)}</td><td>${esc(r.facts)}</td><td>${esc(r.delta)}</td><td class="note">${esc(r.note)}</td></tr>`,
          )
          .join('')}</tbody>
      </table>`,
      )
      .join('');
    const layers = extra.layerRows
      .map(
        (l) =>
          `<tr><td>${esc(l.layer)}</td><td>${Object.entries(l.counts)
            .map(([k, v]) => `${v} ${esc(k)}`)
            .join(', ')}</td><td>${l.total}</td></tr>`,
      )
      .join('');
    const warnings = report.warnings.length ? `<h3>Warnings — DXF is trusted</h3><ul class="warn">${report.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
    el.innerHTML = `
      <header>
        <div>
          <div class="eyebrow">Step 1 · DXF validation</div>
          <h2>${esc(extra.title)}</h2>
          <div class="sub">${esc(extra.source)}</div>
        </div>
        <button class="close" title="Close (V)">✕</button>
      </header>
      <div class="totals">
        <span class="st-ok">✓ ${t.ok} match</span><span class="st-warn">⚠ ${t.warn} differ</span><span class="st-missing">✗ ${t.missing} missing</span><span class="st-extra">+ ${t.extra} extra</span>
      </div>
      <div class="scroll">
        ${sections}
        ${warnings}
        <h3>Entities per layer</h3>
        <table class="layers"><thead><tr><th>Layer</th><th>Entities</th><th>Total</th></tr></thead><tbody>${layers}</tbody></table>
      </div>`;
    el.querySelector('.close')?.addEventListener('click', () => this.toggle(false));
    document.body.appendChild(el);
    this.el = el;
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }
  toggle(force?: boolean): void {
    const show = force ?? !this.visible;
    this.el.classList.toggle('hidden', !show);
  }
}
