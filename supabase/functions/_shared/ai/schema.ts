// Pure TypeScript (no Deno/Node APIs) so it runs in Edge Functions and in `npm test`.

export const AI_MODES = [
  'calculator', // будівельний калькулятор
  'photo', // аналіз фотографій
  'materials', // розрахунок матеріалів
  'estimate', // кошторис робіт
  'price', // розрахунок вартості
  'receipt', // аналіз чеків і рахунків
  'document', // формування документів
  'consult', // професійні консультації
  'translate', // переклад
  'finance', // аналіз фінансів
] as const;
export type AiMode = (typeof AI_MODES)[number];

export const WORK_TYPES = [
  'screed', 'concrete', 'stairs', 'foundation', 'masonry', 'drywall', 'plaster', 'putty', 'painting',
  'tiling', 'roofing', 'insulation', 'facade', 'flooring', 'windows_doors', 'plumbing', 'electrical',
  'demolition', 'landscaping', 'cleaning', 'other',
] as const;
export type WorkType = (typeof WORK_TYPES)[number];

export const DIMENSION_KEYS = [
  'length', 'width', 'height', 'thickness', 'area', 'volume', 'perimeter', 'count',
  'openings_area', 'material_price', 'labor_price', 'waste_percent', 'layers', 'steps',
] as const;
export type DimensionKey = (typeof DIMENSION_KEYS)[number];

export const SAFETY_FLAGS = ['structural', 'gas', 'electrical', 'asbestos', 'height_work'] as const;

/** Where a number came from. AI estimates must never be shown as measurements. */
export type ValueSource = 'user' | 'ai_estimate';

export type AiInput = { key: DimensionKey; value: number; unit: string; source: ValueSource };
export type AiMissing = { key: DimensionKey; question: string };

export type AiResult = {
  mode: AiMode;
  work_type: WorkType | null;
  summary: string;
  inputs: AiInput[];
  missing: AiMissing[];
  visible_elements: string[];
  suggested_works: WorkType[];
  safety_flags: (typeof SAFETY_FLAGS)[number][];
  answer: string | null;
};

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: 'null' }] });

/** JSON Schema for OpenAI structured outputs (strict: every property required, no extras). */
export const AI_RESULT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['mode', 'work_type', 'summary', 'inputs', 'missing', 'visible_elements', 'suggested_works', 'safety_flags', 'answer'],
  properties: {
    mode: { type: 'string', enum: [...AI_MODES] },
    work_type: nullable({ type: 'string', enum: [...WORK_TYPES] }),
    summary: { type: 'string' },
    inputs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'value', 'unit', 'source'],
        properties: {
          key: { type: 'string', enum: [...DIMENSION_KEYS] },
          value: { type: 'number' },
          unit: { type: 'string' },
          source: { type: 'string', enum: ['user', 'ai_estimate'] },
        },
      },
    },
    missing: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'question'],
        properties: { key: { type: 'string', enum: [...DIMENSION_KEYS] }, question: { type: 'string' } },
      },
    },
    visible_elements: { type: 'array', items: { type: 'string' } },
    suggested_works: { type: 'array', items: { type: 'string', enum: [...WORK_TYPES] } },
    safety_flags: { type: 'array', items: { type: 'string', enum: [...SAFETY_FLAGS] } },
    answer: nullable({ type: 'string' }),
  },
} as const;

const isStr = (v: unknown): v is string => typeof v === 'string';
const inList = <T extends string>(list: readonly T[], v: unknown): v is T => isStr(v) && (list as readonly string[]).includes(v);

/**
 * Server-side validation of model output. Never trust the model to follow the schema:
 * clamps strings, drops unknown enums, rejects non-finite / negative numbers.
 */
export function validateAiResult(raw: unknown, userText = ''): { ok: true; value: AiResult } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'not_object' };
  const r = raw as Record<string, unknown>;
  if (!inList(AI_MODES, r.mode)) return { ok: false, error: 'bad_mode' };
  const work_type = r.work_type == null ? null : inList(WORK_TYPES, r.work_type) ? r.work_type : 'other';
  const clamp = (s: unknown, n: number) => (isStr(s) ? s.slice(0, n) : '');

  const numbersInText = new Set((userText.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => Number(x.replace(',', '.'))));

  const inputs: AiInput[] = [];
  for (const it of Array.isArray(r.inputs) ? r.inputs.slice(0, 30) : []) {
    const o = it as Record<string, unknown>;
    if (!inList(DIMENSION_KEYS, o.key)) continue;
    const value = typeof o.value === 'number' ? o.value : NaN;
    if (!Number.isFinite(value) || value < 0 || value > 1e7) continue;
    let source: ValueSource = o.source === 'user' ? 'user' : 'ai_estimate';
    // Anti-hallucination: a value can only be "user" if that number literally appears in the user's text.
    if (source === 'user' && userText && !numbersInText.has(value)) source = 'ai_estimate';
    inputs.push({ key: o.key, value, unit: clamp(o.unit, 12), source });
  }

  const missing: AiMissing[] = [];
  for (const it of Array.isArray(r.missing) ? r.missing.slice(0, 10) : []) {
    const o = it as Record<string, unknown>;
    if (inList(DIMENSION_KEYS, o.key)) missing.push({ key: o.key, question: clamp(o.question, 200) });
  }

  return {
    ok: true,
    value: {
      mode: r.mode,
      work_type,
      summary: clamp(r.summary, 600),
      inputs,
      missing,
      visible_elements: (Array.isArray(r.visible_elements) ? r.visible_elements : []).filter(isStr).slice(0, 20).map((s) => s.slice(0, 80)),
      suggested_works: (Array.isArray(r.suggested_works) ? r.suggested_works : []).filter((w): w is WorkType => inList(WORK_TYPES, w)).slice(0, 10),
      safety_flags: (Array.isArray(r.safety_flags) ? r.safety_flags : []).filter((f): f is (typeof SAFETY_FLAGS)[number] => inList(SAFETY_FLAGS, f)),
      answer: r.answer == null ? null : clamp(r.answer, 4000),
    },
  };
}
