import type { Cents } from '../money';

export type WorkType =
  | 'screed' | 'concrete' | 'stairs' | 'foundation' | 'masonry' | 'drywall' | 'plaster' | 'putty'
  | 'painting' | 'tiling' | 'roofing' | 'insulation' | 'facade' | 'flooring' | 'windows_doors'
  | 'plumbing' | 'electrical' | 'demolition' | 'landscaping' | 'cleaning' | 'other';

export type FieldKey =
  | 'length' | 'width' | 'height' | 'thickness' | 'area' | 'perimeter' | 'count' | 'openings_area'
  | 'layers' | 'steps' | 'waste_percent' | 'labor_price' | 'material_markup';

export type FieldDef = {
  key: FieldKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  step?: number;
  /** Used when the user leaves it empty. Shown in UI as a placeholder, never silently as a measurement. */
  default?: number;
};

export type Values = Partial<Record<FieldKey, number>>;

export type MaterialLine = {
  id: string;
  name: string;
  /** Exact need incl. waste, in `unit`. */
  quantity: number;
  unit: string;
  /** Rounded up to whole packs when the material is sold in packs. */
  packs?: number;
  packLabel?: string;
  /** Price per pack (if packs) or per unit, cents. */
  unitPriceCents: Cents;
  totalCents: Cents;
};

export type CalcResult = {
  workType: WorkType;
  area?: number; // m²
  volume?: number; // m³
  perimeter?: number; // m
  laborQuantity: number;
  laborUnit: string;
  materials: MaterialLine[];
  materialsCents: Cents;
  materialsMarkupCents: Cents;
  laborCents: Cents;
  totalCents: Cents;
  /** Labour + markup on materials (materials bought at cost). */
  profitCents: Cents;
  durationDays: number;
  wastePercent: number;
  warnings: string[];
  needsProfessionalCheck: boolean;
};

export type CalcOutcome =
  | { ok: true; result: CalcResult }
  | { ok: false; missing: { key: FieldKey; label: string }[]; errors: { key: FieldKey; message: string }[] };
