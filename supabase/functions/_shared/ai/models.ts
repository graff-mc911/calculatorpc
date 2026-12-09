// Model routing: the cheapest model that can do the job (ТЗ: прості завдання — економна модель,
// фото/документи — мультимодальна, складні професійні — потужніша; математика й фінанси — код без AI).
// Model names come from secrets so a deprecation is a config change, not a code change.
// Defaults checked 2026-12-09 against developers.openai.com (gpt-5*/gpt-4o-mini are deprecated,
// gpt-5-mini shuts down 2026-12-11; replacements below).
import type { AiMode } from './schema.ts';

export type Tier = 'economy' | 'vision' | 'pro';

export const DEFAULT_MODELS: Record<Tier, string> = {
  economy: 'gpt-6-luna', // $0.05 / $0.25 per 1M — text, classification, short answers
  vision: 'gpt-6.1-terra', // $0.50 / $2.50 — photos, receipts, documents
  pro: 'gpt-6.2-sol', // $2 / $10 — long professional estimates and consultations
};

/** Output caps per tier: bounded answers keep the cost of one request bounded. */
export const TIER_MAX_OUTPUT_TOKENS: Record<Tier, number> = { economy: 900, vision: 1200, pro: 2000 };

/** Modes that may need the stronger model when the task is long enough to be a real professional case. */
const COMPLEX_MODES: readonly AiMode[] = ['estimate', 'consult', 'document'];
export const COMPLEX_MIN_CHARS = 400;

export function chooseTier(input: { mode: AiMode | null; textLength: number; imageCount: number }): { tier: Tier; reason: string } {
  if (input.imageCount > 0) return { tier: 'vision', reason: 'images' };
  if (input.mode && COMPLEX_MODES.includes(input.mode) && input.textLength >= COMPLEX_MIN_CHARS) {
    return { tier: 'pro', reason: `complex_${input.mode}` };
  }
  return { tier: 'economy', reason: 'simple' };
}

/** Secrets AI_MODEL_ECONOMY / AI_MODEL_VISION / AI_MODEL_PRO override the defaults. */
export function modelsFromEnv(get: (name: string) => string | undefined): Record<Tier, string> {
  const pick = (name: string, fallback: string) => {
    const v = (get(name) ?? '').trim();
    return /^[a-z0-9][a-z0-9.\-_:]{1,63}$/i.test(v) ? v : fallback;
  };
  return {
    economy: pick('AI_MODEL_ECONOMY', DEFAULT_MODELS.economy),
    vision: pick('AI_MODEL_VISION', DEFAULT_MODELS.vision),
    pro: pick('AI_MODEL_PRO', DEFAULT_MODELS.pro),
  };
}
