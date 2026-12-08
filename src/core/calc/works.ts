import type { FieldDef, FieldKey, WorkType } from './types';

/**
 * Consumption norms (typical manufacturer data; user can override prices, not norms yet).
 * Every number here is a default for an estimate, not a substitute for a site survey.
 */
export type MaterialNorm = {
  id: string;
  name: string;
  unit: string;
  /** quantity of `unit` per base quantity (see `per`) */
  rate: number;
  per: 'area' | 'volume' | 'perimeter' | 'count' | 'area_layer' | 'area_cm' | 'area_mm' | 'steps';
  packSize?: number;
  packLabel?: string;
  /** Default price per pack (or per unit if no pack), cents. 0 = user must enter. */
  defaultPriceCents?: number;
  /** Waste applies to this line (default true). */
  waste?: boolean;
};

export type WorkSpec = {
  id: WorkType;
  label: string;
  /** How area is formed when not entered directly. */
  surface: 'floor' | 'wall' | 'none';
  fields: FieldKey[];
  required: FieldKey[][]; // any one group fully present satisfies
  materials: MaterialNorm[];
  labor: { per: 'area' | 'volume' | 'count' | 'perimeter' | 'steps'; unit: string };
  /** Output per worker per day in labour units (for duration). */
  productivityPerDay: number;
  defaultWaste: number;
  professionalCheck?: boolean;
};

export const FIELD_DEFS: Record<FieldKey, FieldDef> = {
  length: { key: 'length', label: 'Довжина', unit: 'м', min: 0.01, max: 1000, step: 0.01 },
  width: { key: 'width', label: 'Ширина', unit: 'м', min: 0.01, max: 1000, step: 0.01 },
  height: { key: 'height', label: 'Висота', unit: 'м', min: 0.01, max: 100, step: 0.01 },
  thickness: { key: 'thickness', label: 'Товщина', unit: 'см', min: 0.1, max: 200, step: 0.1 },
  area: { key: 'area', label: 'Площа', unit: 'м²', min: 0.01, max: 100000, step: 0.01 },
  perimeter: { key: 'perimeter', label: 'Периметр', unit: 'м', min: 0.01, max: 10000, step: 0.01 },
  count: { key: 'count', label: 'Кількість', unit: 'шт', min: 1, max: 10000, step: 1 },
  openings_area: { key: 'openings_area', label: 'Площа вікон і дверей', unit: 'м²', min: 0, max: 10000, step: 0.01, default: 0 },
  layers: { key: 'layers', label: 'Кількість шарів', unit: 'шар', min: 1, max: 5, step: 1, default: 2 },
  steps: { key: 'steps', label: 'Кількість сходинок', unit: 'шт', min: 1, max: 200, step: 1 },
  waste_percent: { key: 'waste_percent', label: 'Запас', unit: '%', min: 0, max: 50, step: 1 },
  labor_price: { key: 'labor_price', label: 'Ціна роботи', unit: '€', min: 0, max: 1_000_000, step: 0.01 },
  material_markup: { key: 'material_markup', label: 'Націнка на матеріали', unit: '%', min: 0, max: 200, step: 1, default: 0 },
};

const floorFields: FieldKey[] = ['length', 'width', 'area'];
const wallFields: FieldKey[] = ['length', 'height', 'area', 'openings_area'];
const common: FieldKey[] = ['waste_percent', 'labor_price', 'material_markup'];
const floorReq: FieldKey[][] = [['area'], ['length', 'width']];
const wallReq: FieldKey[][] = [['area'], ['length', 'height']];

export const WORKS: Record<WorkType, WorkSpec> = {
  screed: {
    id: 'screed', label: 'Стяжка', surface: 'floor', fields: [...floorFields, 'thickness', ...common],
    required: floorReq.map((g) => [...g, 'thickness']),
    materials: [{ id: 'screed_mix', name: 'Суміш для стяжки', unit: 'кг', rate: 20, per: 'area_cm', packSize: 25, packLabel: 'мішок 25 кг' }],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 30, defaultWaste: 5,
  },
  concrete: {
    id: 'concrete', label: 'Бетон', surface: 'floor', fields: [...floorFields, 'thickness', ...common],
    required: floorReq.map((g) => [...g, 'thickness']),
    materials: [{ id: 'concrete', name: 'Бетон', unit: 'м³', rate: 1, per: 'volume' }],
    labor: { per: 'volume', unit: 'м³' }, productivityPerDay: 6, defaultWaste: 5, professionalCheck: true,
  },
  foundation: {
    id: 'foundation', label: 'Фундамент (стрічковий)', surface: 'none', fields: ['length', 'width', 'height', ...common],
    required: [['length', 'width', 'height']],
    materials: [{ id: 'concrete', name: 'Бетон', unit: 'м³', rate: 1, per: 'volume' }],
    labor: { per: 'volume', unit: 'м³' }, productivityPerDay: 4, defaultWaste: 7, professionalCheck: true,
  },
  stairs: {
    id: 'stairs', label: 'Сходи', surface: 'none', fields: ['steps', 'width', ...common],
    required: [['steps', 'width']],
    materials: [
      { id: 'tread', name: 'Проступ', unit: 'шт', rate: 1, per: 'steps', waste: false },
      { id: 'riser', name: 'Підступенок', unit: 'шт', rate: 1, per: 'steps', waste: false },
    ],
    labor: { per: 'steps', unit: 'сход.' }, productivityPerDay: 6, defaultWaste: 0, professionalCheck: true,
  },
  masonry: {
    id: 'masonry', label: 'Кладка (цегла 250×120×65, ½ цегли)', surface: 'wall', fields: [...wallFields, ...common],
    required: wallReq,
    materials: [
      { id: 'brick', name: 'Цегла', unit: 'шт', rate: 51, per: 'area' },
      { id: 'mortar', name: 'Розчин', unit: 'м³', rate: 0.019, per: 'area' },
    ],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 5, defaultWaste: 5, professionalCheck: true,
  },
  drywall: {
    id: 'drywall', label: 'Гіпсокартон (1 шар, каркас)', surface: 'wall', fields: [...wallFields, ...common],
    required: wallReq,
    materials: [
      { id: 'gkb', name: 'Лист ГКП 2500×1200', unit: 'м²', rate: 1, per: 'area', packSize: 3, packLabel: 'лист 3 м²' },
      { id: 'cd', name: 'Профіль CD 60', unit: 'м', rate: 2.2, per: 'area', packSize: 3, packLabel: 'профіль 3 м' },
      { id: 'ud', name: 'Профіль UD 27', unit: 'м', rate: 0.8, per: 'area', packSize: 3, packLabel: 'профіль 3 м' },
      { id: 'screws', name: 'Шурупи 3,5×25', unit: 'шт', rate: 30, per: 'area', packSize: 1000, packLabel: 'уп. 1000 шт' },
      { id: 'tape', name: 'Стрічка для швів', unit: 'м', rate: 1.2, per: 'area', packSize: 90, packLabel: 'рулон 90 м' },
    ],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 15, defaultWaste: 10,
  },
  plaster: {
    id: 'plaster', label: 'Штукатурка (гіпсова)', surface: 'wall', fields: [...wallFields, 'thickness', ...common],
    required: wallReq.map((g) => [...g, 'thickness']),
    // 0.85 kg/m² per mm → thickness field is in cm: 8.5 kg per m² per cm
    materials: [{ id: 'gypsum_plaster', name: 'Гіпсова штукатурка', unit: 'кг', rate: 8.5, per: 'area_cm', packSize: 30, packLabel: 'мішок 30 кг' }],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 20, defaultWaste: 5,
  },
  putty: {
    id: 'putty', label: 'Шпаклівка', surface: 'wall', fields: [...wallFields, 'layers', ...common],
    required: wallReq,
    materials: [{ id: 'putty', name: 'Шпаклівка фінішна', unit: 'кг', rate: 1.0, per: 'area_layer', packSize: 25, packLabel: 'мішок 25 кг' }],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 25, defaultWaste: 5,
  },
  painting: {
    id: 'painting', label: 'Фарбування', surface: 'wall', fields: [...wallFields, 'layers', ...common],
    required: wallReq,
    materials: [
      { id: 'paint', name: 'Фарба інтер’єрна', unit: 'л', rate: 0.1, per: 'area_layer', packSize: 10, packLabel: 'відро 10 л' },
      { id: 'primer', name: 'Ґрунтовка', unit: 'л', rate: 0.1, per: 'area', packSize: 10, packLabel: 'каністра 10 л' },
    ],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 40, defaultWaste: 5,
  },
  tiling: {
    id: 'tiling', label: 'Плитка', surface: 'floor', fields: [...floorFields, ...common],
    required: floorReq,
    materials: [
      { id: 'tile', name: 'Плитка', unit: 'м²', rate: 1, per: 'area' },
      { id: 'tile_adhesive', name: 'Клей для плитки', unit: 'кг', rate: 4, per: 'area', packSize: 25, packLabel: 'мішок 25 кг' },
      { id: 'grout', name: 'Затирка', unit: 'кг', rate: 0.5, per: 'area', packSize: 2, packLabel: 'уп. 2 кг' },
    ],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 8, defaultWaste: 10,
  },
  roofing: {
    id: 'roofing', label: 'Покрівля', surface: 'floor', fields: [...floorFields, ...common],
    required: floorReq,
    materials: [
      { id: 'roof_cover', name: 'Покрівельне покриття', unit: 'м²', rate: 1, per: 'area' },
      { id: 'underlay', name: 'Підпокрівельна мембрана', unit: 'м²', rate: 1.15, per: 'area', packSize: 75, packLabel: 'рулон 75 м²' },
    ],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 20, defaultWaste: 10, professionalCheck: true,
  },
  insulation: {
    id: 'insulation', label: 'Утеплення', surface: 'wall', fields: [...wallFields, 'thickness', ...common],
    required: wallReq.map((g) => [...g, 'thickness']),
    materials: [{ id: 'insulation_board', name: 'Утеплювач (плити 1200×600)', unit: 'м²', rate: 1, per: 'area', packSize: 0.72, packLabel: 'плита 0,72 м²' }],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 20, defaultWaste: 5,
  },
  facade: {
    id: 'facade', label: 'Фасад (утеплення + штукатурка)', surface: 'wall', fields: [...wallFields, 'thickness', ...common],
    required: wallReq.map((g) => [...g, 'thickness']),
    materials: [
      { id: 'facade_board', name: 'Фасадний утеплювач', unit: 'м²', rate: 1, per: 'area', packSize: 0.5, packLabel: 'плита 0,5 м²' },
      { id: 'facade_adhesive', name: 'Клей-армувальна суміш', unit: 'кг', rate: 9, per: 'area', packSize: 25, packLabel: 'мішок 25 кг' },
      { id: 'mesh', name: 'Сітка фасадна', unit: 'м²', rate: 1.1, per: 'area', packSize: 50, packLabel: 'рулон 50 м²' },
      { id: 'dowels', name: 'Дюбелі тарілчасті', unit: 'шт', rate: 6, per: 'area', packSize: 100, packLabel: 'уп. 100 шт' },
      { id: 'render', name: 'Декоративна штукатурка', unit: 'кг', rate: 3, per: 'area', packSize: 25, packLabel: 'мішок 25 кг' },
    ],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 8, defaultWaste: 7, professionalCheck: false,
  },
  flooring: {
    id: 'flooring', label: 'Підлогове покриття (ламінат)', surface: 'floor', fields: [...floorFields, 'perimeter', ...common],
    required: floorReq,
    materials: [
      { id: 'laminate', name: 'Ламінат', unit: 'м²', rate: 1, per: 'area', packSize: 2.4, packLabel: 'уп. 2,4 м²' },
      { id: 'floor_underlay', name: 'Підкладка', unit: 'м²', rate: 1, per: 'area', packSize: 10, packLabel: 'рулон 10 м²' },
      { id: 'skirting', name: 'Плінтус', unit: 'м', rate: 1, per: 'perimeter', packSize: 2.5, packLabel: 'планка 2,5 м' },
    ],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 25, defaultWaste: 7,
  },
  windows_doors: {
    id: 'windows_doors', label: 'Вікна та двері (монтаж)', surface: 'none', fields: ['count', ...common],
    required: [['count']],
    materials: [{ id: 'foam', name: 'Монтажна піна', unit: 'бал.', rate: 1, per: 'count', waste: false }],
    labor: { per: 'count', unit: 'шт' }, productivityPerDay: 4, defaultWaste: 0,
  },
  plumbing: {
    id: 'plumbing', label: 'Сантехніка', surface: 'none', fields: ['count', ...common],
    required: [['count']], materials: [],
    labor: { per: 'count', unit: 'точка' }, productivityPerDay: 4, defaultWaste: 0,
  },
  electrical: {
    id: 'electrical', label: 'Електромонтаж', surface: 'none', fields: ['count', ...common],
    required: [['count']], materials: [],
    labor: { per: 'count', unit: 'точка' }, productivityPerDay: 8, defaultWaste: 0, professionalCheck: true,
  },
  demolition: {
    id: 'demolition', label: 'Демонтаж', surface: 'floor', fields: [...floorFields, ...common],
    required: floorReq, materials: [],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 20, defaultWaste: 0,
  },
  landscaping: {
    id: 'landscaping', label: 'Ландшафтні роботи', surface: 'floor', fields: [...floorFields, ...common],
    required: floorReq, materials: [],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 40, defaultWaste: 0,
  },
  cleaning: {
    id: 'cleaning', label: 'Клінінг', surface: 'floor', fields: [...floorFields, ...common],
    required: floorReq, materials: [],
    labor: { per: 'area', unit: 'м²' }, productivityPerDay: 80, defaultWaste: 0,
  },
  other: {
    id: 'other', label: 'Інші роботи', surface: 'none', fields: ['count', ...common],
    required: [['count']], materials: [],
    labor: { per: 'count', unit: 'од.' }, productivityPerDay: 1, defaultWaste: 0,
  },
};

export const WORK_LIST: WorkSpec[] = Object.values(WORKS);
