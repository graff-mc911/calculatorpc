import { mulCents, pctCents, sumCents, toCents, type Cents } from '../money';
import type { CalcOutcome, FieldKey, MaterialLine, Values, WorkType } from './types';
import { FIELD_DEFS, WORKS, type MaterialNorm } from './works';

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const has = (v: Values, k: FieldKey) => typeof v[k] === 'number' && Number.isFinite(v[k]!);

export type Prices = Record<string, Cents>;

/**
 * Deterministic calculator: quantities, waste, packs, cost, duration.
 * Never guesses a missing dimension — returns `missing` instead.
 */
export function calculate(workType: WorkType, values: Values, prices: Prices = {}): CalcOutcome {
  const spec = WORKS[workType];
  if (!spec) return { ok: false, missing: [], errors: [{ key: 'count', message: 'Невідомий тип робіт' }] };

  // 1. range validation (only for fields this work uses)
  const errors: { key: FieldKey; message: string }[] = [];
  for (const k of spec.fields) {
    if (!has(values, k)) continue;
    const d = FIELD_DEFS[k];
    const x = values[k]!;
    if (x < d.min || x > d.max) errors.push({ key: k, message: `${d.label}: від ${d.min} до ${d.max} ${d.unit}` });
  }

  // 2. required groups
  const satisfied = spec.required.some((g) => g.every((k) => has(values, k)));
  if (!satisfied || errors.length) {
    const best = [...spec.required].sort((a, b) => b.filter((k) => has(values, k)).length - a.filter((k) => has(values, k)).length)[0] || [];
    const missing = satisfied ? [] : best.filter((k) => !has(values, k)).map((k) => ({ key: k, label: FIELD_DEFS[k].label }));
    return { ok: false, missing, errors };
  }

  const warnings: string[] = [];

  // 3. geometry
  let area: number | undefined;
  if (spec.surface === 'floor') area = values.area ?? values.length! * values.width!;
  if (spec.surface === 'wall') {
    const gross = values.area ?? values.length! * values.height!;
    area = gross - (values.openings_area ?? 0);
    if (area <= 0) return { ok: false, missing: [], errors: [{ key: 'openings_area', message: 'Площа прорізів більша за площу стіни' }] };
  }
  let perimeter = values.perimeter;
  if (perimeter === undefined && spec.surface === 'floor' && has(values, 'length') && has(values, 'width')) {
    perimeter = 2 * (values.length! + values.width!);
  }
  let volume: number | undefined;
  if (workType === 'foundation') volume = values.length! * values.width! * values.height!;
  else if (area !== undefined && has(values, 'thickness') && ['screed', 'concrete', 'insulation', 'facade'].includes(workType)) {
    volume = (area * values.thickness!) / 100;
  }

  const layers = values.layers ?? FIELD_DEFS.layers.default!;
  const waste = values.waste_percent ?? spec.defaultWaste;

  const base = (per: MaterialNorm['per'] | 'steps'): number | undefined => {
    switch (per) {
      case 'area': return area;
      case 'volume': return volume;
      case 'perimeter': return perimeter;
      case 'count': return values.count;
      case 'steps': return values.steps;
      case 'area_layer': return area !== undefined ? area * layers : undefined;
      case 'area_cm': return area !== undefined && has(values, 'thickness') ? area * values.thickness! : undefined;
      case 'area_mm': return area !== undefined && has(values, 'thickness') ? area * values.thickness! * 10 : undefined;
    }
  };

  // 4. materials
  const materials: MaterialLine[] = [];
  for (const m of spec.materials) {
    const b = base(m.per);
    if (b === undefined) {
      if (m.per === 'perimeter') warnings.push(`${m.name}: не пораховано — вкажіть периметр`);
      continue;
    }
    const quantity = round(m.rate * b * (m.waste === false ? 1 : 1 + waste / 100));
    const packs = m.packSize ? Math.ceil(quantity / m.packSize - 1e-9) : undefined;
    const unitPriceCents = prices[m.id] ?? m.defaultPriceCents ?? 0;
    const totalCents = mulCents(unitPriceCents, packs ?? quantity);
    materials.push({ id: m.id, name: m.name, quantity, unit: m.unit, packs, packLabel: m.packLabel, unitPriceCents, totalCents });
  }
  if (materials.length && materials.every((m) => m.unitPriceCents === 0)) warnings.push('Ціни матеріалів не вказані — вартість матеріалів 0');

  // 5. labour, totals
  const laborQuantity = round(base(spec.labor.per) ?? 0);
  const laborPrice = has(values, 'labor_price') ? toCents(values.labor_price!) ?? 0 : 0;
  if (!laborPrice) warnings.push('Ціна роботи не вказана');
  const laborCents = mulCents(laborPrice, laborQuantity);
  const materialsCents = sumCents(materials.map((m) => m.totalCents));
  const materialsMarkupCents = pctCents(materialsCents, values.material_markup ?? 0);
  const totalCents = materialsCents + materialsMarkupCents + laborCents;
  const durationDays = laborQuantity > 0 ? Math.max(0.5, Math.ceil((laborQuantity / spec.productivityPerDay) * 2) / 2) : 0;

  if (spec.professionalCheck) warnings.push('Потрібна перевірка фахівцем (несучі конструкції / електрика / покрівля)');

  return {
    ok: true,
    result: {
      workType,
      area: area !== undefined ? round(area, 2) : undefined,
      volume: volume !== undefined ? round(volume, 3) : undefined,
      perimeter: perimeter !== undefined ? round(perimeter, 2) : undefined,
      laborQuantity,
      laborUnit: spec.labor.unit,
      materials,
      materialsCents,
      materialsMarkupCents,
      laborCents,
      totalCents,
      profitCents: laborCents + materialsMarkupCents,
      durationDays,
      wastePercent: waste,
      warnings,
      needsProfessionalCheck: !!spec.professionalCheck,
    },
  };
}
