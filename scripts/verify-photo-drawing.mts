import { distPx, lineMetres, scaleFromReference, type Shape } from '../src/core/photo/measure.ts';
import { roomPlanSvg } from '../src/core/drawing/roomPlan.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

const door: Shape = { kind: 'line', a: { x: 100, y: 100 }, b: { x: 100, y: 310 }, reference: true }; // 210 px = 2.10 m door
const wall: Shape = { kind: 'line', a: { x: 0, y: 400 }, b: { x: 360, y: 400 } };
ok(distPx(door.a, door.b) === 210, 'pixel distance');
ok(scaleFromReference([wall], 2.1) === null, 'no reference line → not calibrated');
ok(scaleFromReference([door, wall], null) === null, 'no reference length → not calibrated');
ok(scaleFromReference([door, wall], -1) === null, 'negative reference rejected');
ok(scaleFromReference([{ kind: 'line', a: { x: 0, y: 0 }, b: { x: 3, y: 4 }, reference: true }], 1) === null, 'tiny reference rejected');
const k = scaleFromReference([door, wall], 2.1);
ok(k !== null && Math.abs(k - 0.01) < 1e-12, '1 px = 1 cm');
ok(lineMetres(wall as Extract<Shape, { kind: 'line' }>, k) === 3.6, 'wall 360 px → 3.6 m');
ok(lineMetres(wall as Extract<Shape, { kind: 'line' }>, null) === null, 'uncalibrated → no metres');

const svg = roomPlanSvg({ length: 4.2, width: 3.6, height: 2.7, title: 'Кухня <script>' });
ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), 'valid svg wrapper');
ok(svg.includes('4,2 м') && svg.includes('3,6 м'), 'dimension labels');
ok(svg.includes('15,12 м²'), 'area label');
ok(svg.includes('h = 2,7 м'), 'height label');
ok(!svg.includes('<script>') && svg.includes('&lt;script&gt;'), 'title escaped');
let threw = false;
try { roomPlanSvg({ length: 0, width: 3 }); } catch { threw = true; }
ok(threw, 'zero length rejected');

if (failed) { console.error(`\n${failed} failed, ${passed} passed`); process.exit(1); }
console.log(`\nAll photo/drawing checks passed (${passed})`);
