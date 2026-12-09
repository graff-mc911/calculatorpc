// AI cost per active PRO client per month. This is a model, not a measurement: CI has no API key.
// Input sizes come from the real prompts and schemas in the code.
// Image tokens use OpenAI's published tile formula.
// Output is taken at the per-tier cap, which is pessimistic: real answers are shorter.
// The usage mix is the "standard use" from the spec: 200 AI requests + 50 receipt scans a month.
// Once there is real traffic, the owner panel (stage 5) reads the actual cost from ai_usage.
import { systemPrompt } from '../supabase/functions/_shared/ai/prompt.ts';
import { AI_RESULT_JSON_SCHEMA } from '../supabase/functions/_shared/ai/schema.ts';
import { RECEIPT_JSON_SCHEMA, receiptPrompt } from '../supabase/functions/_shared/receipt/receipt.ts';
import { DEFAULT_MODELS, TIER_MAX_OUTPUT_TOKENS, type Tier } from '../supabase/functions/_shared/ai/models.ts';
import { costMicros } from '../supabase/functions/_shared/ai/pricing.ts';
import { AI_LIMITS, MAX_TEXT_CHARS } from '../supabase/functions/_shared/ai/limits.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

// About 3 chars per token for Ukrainian and JSON (English is about 4, so this is pessimistic for us).
const tokens = (s: string) => Math.ceil(s.length / 3);

// OpenAI vision, high detail: 85 + 170 per 512-px tile.
// The image is first fitted into 2048 px, then its shortest side into 768 px.
function imageTokens(width: number, height: number, detail: 'low' | 'high'): number {
  if (detail === 'low') return 85;
  const fit = Math.min(1, 2048 / Math.max(width, height));
  const w1 = width * fit;
  const h1 = height * fit;
  const shrink = Math.min(1, 768 / Math.min(w1, h1));
  const w2 = w1 * shrink;
  const h2 = h1 * shrink;
  return 85 + 170 * Math.ceil(w2 / 512) * Math.ceil(h2 / 512);
}

const aiSystem = tokens(systemPrompt({ mode: 'calculator', language: 'uk', units: 'metric' })) + tokens(JSON.stringify(AI_RESULT_JSON_SCHEMA));
const receiptSystem = tokens(receiptPrompt('2026-12-09')) + tokens(JSON.stringify(RECEIPT_JSON_SCHEMA));
const photo = imageTokens(1024, 768, 'high'); // the client downsizes AI photos to 1024 px (AI_IMAGE_MAX_SIDE)
const receiptImg = imageTokens(1600, 1200, 'high');

type Kind = { name: string; tier: Tier; count: number; input: number };
const mix: Kind[] = [
  // 200 standard requests
  { name: 'text, simple (calculator, materials, price, translate)', tier: 'economy', count: 140, input: aiSystem + tokens('x'.repeat(300)) },
  { name: 'photo analysis, 2 photos', tier: 'vision', count: 45, input: aiSystem + tokens('x'.repeat(200)) + 2 * photo },
  { name: 'long professional estimate/consult', tier: 'pro', count: 15, input: aiSystem + tokens('x'.repeat(MAX_TEXT_CHARS)) },
  // 50 receipt scans
  { name: 'receipt scan', tier: 'vision', count: 50, input: receiptSystem + tokens('Extract this receipt.') + receiptImg },
];

let totalMicros = 0;
console.log('  kind                                                     model           n   $/req     $/month');
for (const k of mix) {
  const model = DEFAULT_MODELS[k.tier];
  const one = costMicros(model, k.input, TIER_MAX_OUTPUT_TOKENS[k.tier]);
  totalMicros += one * k.count;
  console.log(`  ${k.name.padEnd(56)} ${model.padEnd(15)} ${String(k.count).padStart(3)}  ${(one / 1e6).toFixed(5)}  ${((one * k.count) / 1e6).toFixed(3)}`);
}
const usd = totalMicros / 1e6;
console.log(`  total ≈ $${usd.toFixed(2)} per client per month (output at cap; budgets are in USD, $1 ≤ €1 while the euro trades above the dollar)`);

ok(mix.slice(0, 3).reduce((s, k) => s + k.count, 0) === 200 && mix[3].count === 50, 'standard mix = 200 AI requests + 50 receipt scans');
ok(usd <= 1.5, `pessimistic cost ≤ 1.50 per client/month ($${usd.toFixed(2)})`);
// Hard guarantee whatever the mix: the server stops AI once the monthly budget is reached.
ok(AI_LIMITS.pro.monthlyBudgetMicros <= 1_500_000, `server-side monthly AI budget for PRO ≤ $1.50 (${AI_LIMITS.pro.monthlyBudgetMicros / 1e6})`);
ok(costMicros(DEFAULT_MODELS.pro, aiSystem + tokens('x'.repeat(MAX_TEXT_CHARS)) + 4 * photo, TIER_MAX_OUTPUT_TOKENS.pro) < 50_000, 'single most expensive request < $0.05');

console.log(`verify-ai-costs: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
