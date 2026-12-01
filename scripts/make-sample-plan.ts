/**
 * Writes public/sample_1plus1_blocks.dxf: a second test drawing in a different drafting style
 * than the main sample — English layer names (A-WALL, A-DOOR, A-GLAZ, A-FURN, A-ANNO-TEXT,
 * A-GRID, A-ANNO-DIMS, A-BALCONY) and doors, windows and furniture as BLOCK references,
 * scaled, rotated and mirrored. It proves the pipeline is not tied to one plan.
 *
 *   npm run sample-plan
 *
 * R12 (AC1009) ASCII DXF, metres ($INSUNITS 6).
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type P = [number, number];
const out: string[] = [];
let handle = 0x100;
const g = (code: number, value: string | number): void => {
  out.push(String(code), typeof value === 'number' ? fmt(value) : value);
};
const fmt = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(Math.round(v * 1e6) / 1e6));
const h = (): void => g(5, (handle++).toString(16).toUpperCase());

function line(layer: string, a: P, b: P): void {
  g(0, 'LINE');
  h();
  g(8, layer);
  g(10, a[0]);
  g(20, a[1]);
  g(30, 0);
  g(11, b[0]);
  g(21, b[1]);
  g(31, 0);
}

function poly(layer: string, pts: P[], closed: boolean): void {
  g(0, 'POLYLINE');
  h();
  g(8, layer);
  g(66, 1);
  g(10, 0);
  g(20, 0);
  g(30, 0);
  g(70, closed ? 1 : 0);
  for (const [x, y] of pts) {
    g(0, 'VERTEX');
    h();
    g(8, layer);
    g(10, x);
    g(20, y);
    g(30, 0);
  }
  g(0, 'SEQEND');
  h();
  g(8, layer);
}

const rect = (layer: string, x0: number, y0: number, x1: number, y1: number): void =>
  poly(
    layer,
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    true,
  );

function circle(layer: string, c: P, r: number): void {
  g(0, 'CIRCLE');
  h();
  g(8, layer);
  g(10, c[0]);
  g(20, c[1]);
  g(30, 0);
  g(40, r);
}

function arc(layer: string, c: P, r: number, a0: number, a1: number): void {
  g(0, 'ARC');
  h();
  g(8, layer);
  g(10, c[0]);
  g(20, c[1]);
  g(30, 0);
  g(40, r);
  g(50, a0);
  g(51, a1);
}

/** Centred text (middle-centre alignment). */
function text(layer: string, p: P, height: number, value: string): void {
  g(0, 'TEXT');
  h();
  g(8, layer);
  g(10, p[0]);
  g(20, p[1]);
  g(30, 0);
  g(40, height);
  g(1, value);
  g(72, 1);
  g(11, p[0]);
  g(21, p[1]);
  g(31, 0);
  g(73, 2);
}

function insert(layer: string, block: string, at: P, sx = 1, sy = 1, rotation = 0): void {
  g(0, 'INSERT');
  h();
  g(8, layer);
  g(2, block);
  g(10, at[0]);
  g(20, at[1]);
  g(30, 0);
  if (sx !== 1) g(41, sx);
  if (sy !== 1) g(42, sy);
  if (rotation) g(50, rotation);
}

function block(name: string, body: () => void): void {
  g(0, 'BLOCK');
  g(8, '0');
  g(2, name);
  g(70, 0);
  g(10, 0);
  g(20, 0);
  g(30, 0);
  g(3, name);
  body();
  g(0, 'ENDBLK');
  g(8, '0');
}

// ---- header & tables ---------------------------------------------------------------------------

const LAYERS: [string, number][] = [
  ['A-WALL', 7],
  ['A-DOOR', 30],
  ['A-GLAZ', 5],
  ['A-FURN', 33],
  ['A-ANNO-TEXT', 2],
  ['A-BALCONY', 3],
  ['A-GRID', 1],
  ['A-ANNO-DIMS', 6],
];
g(0, 'SECTION');
g(2, 'HEADER');
g(9, '$ACADVER');
g(1, 'AC1009');
g(9, '$INSUNITS');
g(70, 6);
g(9, '$HANDLING');
g(70, 1);
g(0, 'ENDSEC');
g(0, 'SECTION');
g(2, 'TABLES');
g(0, 'TABLE');
g(2, 'LAYER');
g(70, LAYERS.length + 1);
for (const [name, color] of [['0', 7] as [string, number], ...LAYERS]) {
  g(0, 'LAYER');
  g(2, name);
  g(70, 0);
  g(62, color);
  g(6, 'CONTINUOUS');
}
g(0, 'ENDTAB');
g(0, 'ENDSEC');

// ---- blocks (unit-sized, geometry on layer 0 so it takes the INSERT's layer) ---------------------

g(0, 'SECTION');
g(2, 'BLOCKS');
// Door: hinge at the origin, closed position along +x, open leaf along +y, swing arc 0°→90°.
block('DOOR', () => {
  line('0', [0, 0], [0, 1]);
  arc('0', [0, 0], 1, 0, 90);
});
// Window: unit width along x, unit depth along y (scaled to the wall thickness).
block('WINDOW', () => {
  line('0', [0, 0], [1, 0]);
  line('0', [0, 0.5], [1, 0.5]);
  line('0', [0, 1], [1, 1]);
  line('0', [0, 0], [0, 1]);
  line('0', [1, 0], [1, 1]);
});
// Generic furniture outline: unit square from the origin.
block('BOX', () => rect('0', 0, 0, 1, 1));
// Bed: unit outline with the pillow zone in the top 20 %.
block('BED', () => {
  rect('0', 0, 0, 1, 1);
  rect('0', 0, 0.8, 1, 1);
});
// Dining chair at real size, seat centred on the origin, back towards −y.
block('CHAIR', () => rect('0', -0.2, -0.175, 0.2, 0.175));
g(0, 'ENDSEC');

// ---- entities ------------------------------------------------------------------------------------

g(0, 'SECTION');
g(2, 'ENTITIES');
const W = 'A-WALL';
// Exterior walls (0.25 m), split at the openings.
for (const [x0, x1] of [
  [0, 1.0],
  [3.4, 3.7],
  [4.5, 5.8],
  [7.6, 8.5],
])
  rect(W, x0, 0, x1, 0.25);
for (const [x0, x1] of [
  [0, 1.3],
  [2.5, 5.15],
  [6.1, 8.5],
])
  rect(W, x0, 6.75, x1, 7.0);
for (const [y0, y1] of [
  [0.25, 3.0],
  [4.6, 6.75],
])
  rect(W, 0, y0, 0.25, y1);
for (const [y0, y1] of [
  [0.25, 1.2],
  [2.6, 5.4],
  [6.2, 6.75],
])
  rect(W, 8.25, y0, 8.5, y1);
// Interior walls (0.10 m).
rect(W, 4.8, 0.25, 4.9, 4.6);
rect(W, 4.8, 5.6, 4.9, 6.75);
rect(W, 4.9, 3.9, 5.1, 4.0);
rect(W, 5.9, 3.9, 8.25, 4.0);
rect(W, 6.3, 4.0, 6.4, 4.4);
rect(W, 6.3, 5.1, 6.4, 6.75);

// Doors (block DOOR, scaled to the leaf width; mirrored with a negative y scale).
insert('A-DOOR', 'DOOR', [5.1, 3.9], 0.8, -0.8, 0); // hall → bedroom, swings south
insert('A-DOOR', 'DOOR', [6.1, 6.75], 0.95, 0.95, 180); // entrance, swings into the hall
insert('A-DOOR', 'DOOR', [6.4, 4.4], 0.7, -0.7, 90); // hall → bathroom, swings east
insert('A-DOOR', 'DOOR', [4.5, 0], 0.8, 0.8, 180); // balcony door, swings out

// Windows (block WINDOW: width × wall thickness).
insert('A-GLAZ', 'WINDOW', [1.0, 0], 2.4, 0.25);
insert('A-GLAZ', 'WINDOW', [5.8, 0], 1.8, 0.25);
insert('A-GLAZ', 'WINDOW', [1.3, 6.75], 1.2, 0.25);
insert('A-GLAZ', 'WINDOW', [0.25, 3.0], 1.6, 0.25, 90);
insert('A-GLAZ', 'WINDOW', [8.5, 5.4], 0.8, 0.25, 90);
insert('A-GLAZ', 'WINDOW', [8.5, 1.2], 1.4, 0.25, 90);

// Furniture.
const F = 'A-FURN';
const box = (x0: number, y0: number, x1: number, y1: number): void => insert(F, 'BOX', [x0, y0], x1 - x0, y1 - y0);
box(0.55, 0.8, 1.45, 2.6); // sofa against the west wall
box(2.0, 1.1, 2.6, 2.3); // coffee table
box(4.35, 0.9, 4.8, 2.5); // TV unit against the bedroom wall
box(2.2, 3.4, 3.6, 4.2); // dining table
for (const x of [2.55, 3.25]) {
  insert(F, 'CHAIR', [x, 3.17]); // south side, facing the table
  insert(F, 'CHAIR', [x, 4.43], 1, 1, 180); // north side
}
box(0.25, 6.15, 3.4, 6.75); // kitchen counter along the north wall
circle(F, [1.9, 6.45], 0.18); // sink
for (const x of [2.7, 2.95, 3.2]) circle(F, [x, 6.45], 0.09); // hob
box(1.2, 4.9, 2.8, 5.7); // island
// Double bed, head at the east wall (block turned −90°), clear of the bedroom door's swing.
insert(F, 'BED', [6.25, 2.7], 1.6, 2.0, -90);
box(7.8, 0.6, 8.25, 1.05); // nightstands beside the head
box(7.8, 2.75, 8.25, 3.2);
box(4.9, 0.4, 5.5, 2.2); // wardrobe
box(6.4, 6.0, 8.1, 6.75); // bathtub
box(8.05, 4.45, 8.25, 4.75); // WC tank
// WC bowl. ELLIPSE is not part of R12, but common readers (dxf-parser, LibreCAD) accept it.
g(0, 'ELLIPSE');
h();
g(8, F);
g(10, 7.8);
g(20, 4.6);
g(30, 0);
g(11, 0.28);
g(21, 0);
g(31, 0);
g(40, 0.65);
g(41, 0);
g(42, 2 * Math.PI);
box(6.4, 5.15, 6.85, 5.95); // vanity
box(5.95, 5.15, 6.3, 5.75); // shoe cabinet, between the bathroom door and the entrance swing

// Balcony slab outline and parapet.
poly(
  'A-BALCONY',
  [
    [0.6, 0],
    [0.6, -1.4],
    [4.7, -1.4],
    [4.7, 0],
  ],
  false,
);
poly(
  'A-BALCONY',
  [
    [0.7, 0],
    [0.7, -1.3],
    [4.6, -1.3],
    [4.6, 0],
  ],
  false,
);

// Room names + areas (the area text sits under the name).
const T = 'A-ANNO-TEXT';
const room = (p: P, name: string, area: string): void => {
  text(T, p, 0.2, name);
  text(T, [p[0], p[1] - 0.3], 0.15, `${area} m\\U+00B2`);
};
room([3.3, 2.9], 'LIVING + KITCHEN', '29.58');
room([5.9, 2.9], 'BEDROOM', '12.23');
room([7.3, 5.0], 'BATHROOM', '5.09');
room([5.6, 5.2], 'HALL', '3.85');
room([2.65, -0.55], 'BALCONY', '5.74');
text(T, [5.62, 7.6], 0.16, 'ENTRANCE');

// North arrow, turned 30° east of the sheet's up direction.
const na: P = [10.2, 8.2];
const rot = (p: P, deg: number): P => {
  const a = (deg * Math.PI) / 180;
  return [na[0] + p[0] * Math.cos(a) - p[1] * Math.sin(a), na[1] + p[0] * Math.sin(a) + p[1] * Math.cos(a)];
};
circle(T, na, 0.5);
poly(T, [rot([0, 0.45], -30), rot([0.2, -0.35], -30), rot([-0.2, -0.35], -30)], true);
const nl = rot([0, 0.75], -30);
text(T, nl, 0.25, 'N');

// Structural grid with bubbles.
const G = 'A-GRID';
['A', 'B', 'C'].forEach((label, i) => {
  const x = [0.125, 4.85, 8.375][i];
  line(G, [x, -2.4], [x, 9.2]);
  circle(G, [x, 9.5], 0.3);
  text(G, [x, 9.5], 0.25, label);
});
['1', '2', '3'].forEach((label, i) => {
  const y = [0.125, 3.95, 6.875][i];
  line(G, [-1.8, y], [10.3, y]);
  circle(G, [-2.1, y], 0.3);
  text(G, [-2.1, y], 0.25, label);
});

// Overall dimension along the south side (plain lines + text).
const D = 'A-ANNO-DIMS';
line(D, [0, -2.0], [8.5, -2.0]);
line(D, [0, -2.15], [0, -1.85]);
line(D, [8.5, -2.15], [8.5, -1.85]);
text(D, [4.25, -1.8], 0.18, '8.50');
g(0, 'ENDSEC');
g(0, 'EOF');

const file = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public'), 'sample_1plus1_blocks.dxf');
writeFileSync(file, `${out.join('\n')}\n`);
console.log(`wrote ${file} (${out.length / 2} group codes)`);
