/**
 * `npm run audit-furniture [file.dxf]` — checks the furniture plan for overlapping pieces, pieces
 * standing in a door's swing or in front of a doorway / passage, and pieces outside their room.
 * Exits with code 1 when a problem is found (used by the tests).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONFIG } from '../src/config';
import { parseDxfText } from '../src/dxf/load';
import { analyzePlan } from '../src/plan/analyze';
import { auditFurniture } from '../src/plan/audit';

const file = resolve(process.cwd(), process.argv[2] ?? `public/${CONFIG.dxf.file}`);
const plan = analyzePlan(parseDxfText(readFileSync(file, 'utf8'), file));
const issues = auditFurniture(plan);
for (const i of issues) console.log(`${i.kind.padEnd(10)} ${i.a}${i.b ? ` × ${i.b}` : ''}  ${i.detail}`);
console.log(`${issues.length} issue(s) in ${plan.furniturePlan.placements.length} placements`);
process.exitCode = issues.length ? 1 : 0;
