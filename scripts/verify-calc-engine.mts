import { calculate } from '../src/core/calc/engine.ts';
import { WORK_LIST } from '../src/core/calc/works.ts';
import { workItemsFromResult } from '../src/core/calc/toWorkItems.ts';
import { toCents, mulCents, pctCents } from '../src/core/money.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));
const near = (a: number | undefined, b: number, eps = 1e-6) => a !== undefined && Math.abs(a - b) < eps;

// ---- money ----
ok(toCents('1.234,56') === 123456, 'EU format');
ok(toCents('1,234.56') === 123456, 'US format');
ok(toCents('1.234.567,8') === 123456780, 'EU millions');
ok(toCents('12,500') === 1250000, 'comma thousands');
ok(toCents('1.234') === 123400, 'single dot + 3 digits = thousands');
ok(toCents('12,5') === 1250, 'comma decimal');
ok(toCents('0.105') === 11, 'half-up on third decimal');
ok(toCents('-7,10 €') === -710, 'negative with currency');
ok(toCents('abc') === null && toCents('') === null && toCents('1,2,3.4.5') === null, 'junk rejected');
ok(toCents(0.1 + 0.2) === 30, 'float input rounded to cents');
ok(mulCents(850, 12) === 10200, '8.50 × 12');
ok(mulCents(1999, 0.5) === 1000, 'half-up 9.995 → 10.00');
ok(pctCents(10000, 21) === 2100, '21% of 100');
// classic float trap: 0.1+0.2 summed 10 times in cents stays exact
ok(Array.from({ length: 10 }, () => toCents('0.30')!).reduce((a, b) => a + b, 0) === 300, 'no float drift in sums');

// ---- every work type has a working minimal input ----
for (const w of WORK_LIST) {
  const v: Record<string, number> = {};
  for (const k of w.required[0]) v[k] = k === 'thickness' ? 5 : k === 'count' || k === 'steps' ? 3 : 4;
  const r = calculate(w.id, v);
  ok(r.ok, `${w.id}: computes with minimal required fields`);
}

// ---- missing data is reported, never guessed ----
{
  const r = calculate('screed', { length: 4.2 });
  ok(!r.ok && r.missing.map((m) => m.key).sort().join() === 'thickness,width', `screed missing width+thickness (${!r.ok && r.missing.map((m) => m.key)})`);
  const r2 = calculate('painting', {});
  ok(!r2.ok && r2.missing.length > 0, 'painting with nothing → missing');
  const r3 = calculate('tiling', { area: -5 });
  ok(!r3.ok && r3.errors.length === 1, 'negative area rejected');
  const r4 = calculate('painting', { area: 10, openings_area: 12 });
  ok(!r4.ok && r4.errors[0]?.key === 'openings_area', 'openings larger than wall rejected');
}

// ---- screed 4.2 × 3.6 × 5 cm ----
{
  const r = calculate('screed', { length: 4.2, width: 3.6, thickness: 5, waste_percent: 5, labor_price: 12 }, { screed_mix: 650 });
  ok(r.ok, 'screed ok');
  if (r.ok) {
    const x = r.result;
    ok(near(x.area, 15.12), 'area 15.12');
    ok(near(x.volume, 0.756), 'volume 0.756 m³');
    ok(near(x.perimeter, 15.6), 'perimeter 15.6');
    const mix = x.materials[0];
    // 15.12 × 5 cm × 20 kg × 1.05 = 1587.6 kg → 64 bags
    ok(near(mix.quantity, 1587.6) && mix.packs === 64, `mix 1587.6 kg / 64 bags (got ${mix.quantity}/${mix.packs})`);
    ok(x.materialsCents === 64 * 650, 'materials 64 × 6.50');
    ok(x.laborCents === 18144, 'labor 15.12 × 12 = 181.44');
    ok(x.totalCents === 64 * 650 + 18144, 'total = materials + labor');
    ok(x.profitCents === 18144, 'profit = labor when no markup');
    ok(x.durationDays === 1, '15.12 m² at 30 m²/day → rounded up to 1 day');
  }
}

// ---- painting walls: perimeter-free, openings, layers ----
{
  const r = calculate('painting', { length: 15.6, height: 2.7, openings_area: 3.6, layers: 2, waste_percent: 0 });
  ok(r.ok, 'painting ok');
  if (r.ok) {
    ok(near(r.result.area, 38.52), 'wall area 15.6×2.7 − 3.6 = 38.52');
    const paint = r.result.materials.find((m) => m.id === 'paint')!;
    ok(near(paint.quantity, 7.704) && paint.packs === 1, 'paint 7.704 l → 1 bucket');
    ok(r.result.warnings.some((w) => w.includes('Ціни матеріалів')), 'warns when material prices missing');
  }
}

// ---- tiling with markup ----
{
  const r = calculate('tiling', { area: 20, labor_price: 25, material_markup: 10 }, { tile: 1800, tile_adhesive: 900, grout: 700 });
  if (r.ok) {
    const tile = r.result.materials.find((m) => m.id === 'tile')!;
    ok(near(tile.quantity, 22), 'tile 20 m² + 10% = 22');
    const adhesive = r.result.materials.find((m) => m.id === 'tile_adhesive')!;
    ok(adhesive.packs === 4, '88 kg adhesive → 4 bags');
    const mat = 22 * 1800 + 4 * 900 + 6 * 700; // grout 11 kg → 6 packs of 2 kg
    ok(r.result.materialsCents === mat, `materials sum ${r.result.materialsCents} = ${mat}`);
    ok(r.result.materialsMarkupCents === Math.round(mat * 0.1), 'markup 10%');
    ok(r.result.profitCents === 50000 + Math.round(mat * 0.1), 'profit = labor + markup');
  } else ok(false, 'tiling failed');
}

// ---- flooring skirting depends on perimeter ----
{
  const a = calculate('flooring', { area: 20 });
  ok(a.ok && !a.result.materials.some((m) => m.id === 'skirting') && a.result.warnings.some((w) => w.includes('периметр')), 'no perimeter → skirting skipped with warning');
  const b = calculate('flooring', { length: 5, width: 4 });
  ok(b.ok && b.result.materials.some((m) => m.id === 'skirting' && near(m.quantity, 19.26)), 'perimeter from L×W → skirting 18 m + 7%');
}

// ---- professional check flags ----
ok((() => { const r = calculate('foundation', { length: 10, width: 0.4, height: 0.8 }); return r.ok && r.result.needsProfessionalCheck && near(r.result.volume, 3.2); })(), 'foundation: 3.2 m³ + pro check');
ok((() => { const r = calculate('electrical', { count: 12 }); return r.ok && r.result.needsProfessionalCheck; })(), 'electrical flagged');

// ---- saving to an object keeps the material markup (object total = calculator total) ----
{
  const r = calculate('flooring', { length: 5, width: 4, material_markup: 20, labor_price: 10 }, { laminate: 1299, floor_underlay: 250, skirting: 333 });
  if (r.ok) {
    const rows = workItemsFromResult(r.result, { workLabel: 'Підлога', laborUnit: 'm2', markupPercent: 20 });
    const markup = rows.find((x) => x.title.startsWith('Націнка'));
    ok(r.result.materialsMarkupCents > 0 && markup !== undefined && Math.round(markup.unit_price * 100) === r.result.materialsMarkupCents, 'markup saved as its own line');
    const materialsSaved = rows.filter((x) => x.category === 'materials' && x !== markup).reduce((s, x) => s + Math.round(x.quantity * x.unit_price * 100), 0);
    ok(Math.abs(materialsSaved - r.result.materialsCents) <= rows.length, 'saved material lines sum to materials total');
    const totalSaved = rows.reduce((s, x) => s + Math.round(x.quantity * x.unit_price * 100), 0);
    ok(Math.abs(totalSaved - r.result.totalCents) <= rows.length, `saved lines ≈ calculator total (${totalSaved} vs ${r.result.totalCents})`);
  } else ok(false, 'flooring with markup calculates');
  const r0 = calculate('flooring', { area: 20 });
  ok(r0.ok && !workItemsFromResult(r0.result, { workLabel: 'x', laborUnit: 'm2', markupPercent: 0 }).some((x) => x.title.startsWith('Націнка')), 'no markup line when markup is 0');
}

if (failed) {
  console.error(`\n${failed} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`\nAll calc engine checks passed (${passed})`);
