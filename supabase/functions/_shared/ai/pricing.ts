// USD per 1M tokens (standard tier). Source: developers.openai.com/api/docs/pricing, checked 2026-12-08.
// Update when changing AI_MODEL. Unknown models are priced with the most expensive known rate (safe side).
export const MODEL_PRICES_USD_PER_M: Record<string, { input: number; output: number }> = {
  'gpt-5-nano': { input: 0.05, output: 0.4 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-5-mini': { input: 0.25, output: 2.0 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
};

const FALLBACK = { input: 2.0, output: 12.0 };

/** Cost in micro-dollars (integer) — avoids float drift when summing per user. */
export function costMicros(model: string, inputTokens: number, outputTokens: number): number {
  const p = MODEL_PRICES_USD_PER_M[model] ?? FALLBACK;
  return Math.ceil(inputTokens * p.input + outputTokens * p.output);
}
