/**
 * `npm run validate [file.dxf] [--fallback]` — runs the DXF → plan pipeline under Node and prints
 * the per-layer counts, the classification summary and the validation tables.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONFIG } from '../src/config';
import { fallbackLoadResult, parseDxfText, type DxfLoadResult } from '../src/dxf/load';
import { analyzePlan } from '../src/plan/analyze';
import { formatReport, validatePlan } from '../src/plan/validate';

const args = process.argv.slice(2);
const useFallback = args.includes('--fallback');
const fileArg = args.find((a) => !a.startsWith('--'));
const file = resolve(process.cwd(), fileArg ?? `public/${CONFIG.dxf.file}`);

let load: DxfLoadResult;
if (useFallback) {
  load = fallbackLoadResult('--fallback flag');
} else {
  try {
    load = parseDxfText(readFileSync(file, 'utf8'), file);
  } catch (err) {
    load = fallbackLoadResult(err instanceof Error ? err.message : String(err));
  }
}

console.log(`\nDXF: ${load.url}  (${load.source === 'dxf' ? `${load.acadVersion}, ${load.units.name}` : 'fallback from facts'})  — ${load.entities.length} entities\n`);
const types = [...new Set(load.layerCounts.flatMap((l) => Object.keys(l.counts)))].sort();
const w0 = Math.max(6, ...load.layerCounts.map((l) => l.layer.length));
console.log(['Layer'.padEnd(w0), ...types.map((t) => t.padStart(Math.max(5, t.length))), 'total'.padStart(6)].join('  '));
for (const l of load.layerCounts) {
  console.log([l.layer.padEnd(w0), ...types.map((t) => String(l.counts[t] ?? '').padStart(Math.max(5, t.length))), String(l.total).padStart(6)].join('  '));
}
for (const m of load.messages) console.log(`  ! ${m}`);

const plan = analyzePlan(load);
console.log('\nClassification (layer / type → role):');
for (const s of plan.classification.summary) console.log(`  ${s.layer.padEnd(w0)} ${s.type.padEnd(11)} ${String(s.count).padStart(3)} × ${s.role}`);

const report = validatePlan(plan, load);
console.log(`\n${formatReport(report)}`);
if (plan.warnings.length) {
  console.log('Analysis notes:');
  for (const w of plan.warnings) console.log(`  - ${w}`);
}
process.exitCode = report.totals.missing > 0 ? 1 : 0;
