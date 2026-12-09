// USD per 1M tokens (standard tier). Source: developers.openai.com/api/docs/pricing, checked 2026-12-09.
// Unknown models are priced at the most expensive known rate (safe side for budgets).
export const MODEL_PRICES_USD_PER_M: Record<string, { input: number; output: number }> = {
  'gpt-6-luna': { input: 0.05, output: 0.25 },
  'gpt-6.1-terra': { input: 0.5, output: 2.5 },
  'gpt-6.1-sol': { input: 2.0, output: 10.0 },
  'gpt-6.2-sol': { input: 2.0, output: 10.0 },
  'gpt-6.2-astra': { input: 8.0, output: 40.0 },
  'gpt-6-astra': { input: 10.0, output: 50.0 },
  // deprecated, kept so older ai_usage rows and a not-yet-updated secret are still priced
  'gpt-5-nano': { input: 0.05, output: 0.4 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-5-mini': { input: 0.25, output: 2.0 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
};

const FALLBACK = Object.values(MODEL_PRICES_USD_PER_M).reduce(
  (m, p) => ({ input: Math.max(m.input, p.input), output: Math.max(m.output, p.output) }),
  { input: 0, output: 0 },
);

export type PriceTable = Record<string, { input: number; output: number }>;

/** Keep only well-formed, non-negative entries of an owner-edited price table (app_config.ai_prices). */
export function sanitizePrices(raw: unknown): PriceTable {
  const out: PriceTable = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [model, v] of Object.entries(raw as Record<string, unknown>)) {
    const p = v as { input?: unknown; output?: unknown } | null;
    const input = Number(p?.input);
    const output = Number(p?.output);
    if (Number.isFinite(input) && Number.isFinite(output) && input >= 0 && output >= 0) out[model] = { input, output };
  }
  return out;
}

/**
 * Price for a model id; dated snapshots ("gpt-6-luna-2026-10-01") use their base model.
 * `overrides` (app_config.ai_prices) win over the built-in table, so a price change needs no release.
 */
export function priceOf(model: string, overrides: PriceTable = {}): { input: number; output: number } {
  const base = model.replace(/-\d{4}-\d{2}-\d{2}$/, '');
  return overrides[model] ?? overrides[base] ?? MODEL_PRICES_USD_PER_M[model] ?? MODEL_PRICES_USD_PER_M[base] ?? FALLBACK;
}

/** Cost in micro-dollars (integer) — avoids float drift when summing per user. */
export function costMicros(model: string, inputTokens: number, outputTokens: number, overrides: PriceTable = {}): number {
  const p = priceOf(model, overrides);
  return Math.ceil(inputTokens * p.input + outputTokens * p.output);
}
