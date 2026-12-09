import { validateAiResult } from '../supabase/functions/_shared/ai/schema.ts';
import { checkLimits, checkImageDataUrl, planFromSubscription } from '../supabase/functions/_shared/ai/limits.ts';
import { costMicros, MODEL_PRICES_USD_PER_M } from '../supabase/functions/_shared/ai/pricing.ts';
import { chooseTier, DEFAULT_MODELS, modelsFromEnv, TIER_MAX_OUTPUT_TOKENS } from '../supabase/functions/_shared/ai/models.ts';
import { redactPII } from '../supabase/functions/_shared/ai/privacy.ts';
import { handleAiRequest, type UsageRecord } from '../supabase/functions/_shared/ai/router.ts';
import { AiProviderError, type AiProvider, type AiRequest } from '../supabase/functions/_shared/ai/provider.ts';
import { OpenAiProvider } from '../supabase/functions/_shared/ai/openai.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

const base = { mode: 'calculator', work_type: 'screed', summary: 's', inputs: [], missing: [], visible_elements: [], suggested_works: [], safety_flags: [], answer: null };

// ---- schema validation ----
{
  const v = validateAiResult({ ...base, inputs: [
    { key: 'length', value: 4.2, unit: 'm', source: 'user' },
    { key: 'width', value: 3.6, unit: 'm', source: 'user' }, // not in text → hallucinated
    { key: 'height', value: -1, unit: 'm', source: 'user' },
    { key: 'bogus', value: 1, unit: 'm', source: 'user' },
  ] }, 'Стяжка кімнати довжиною 4,2 м');
  ok(v.ok, 'valid result accepted');
  if (v.ok) {
    ok(v.value.inputs.length === 2, 'negative and unknown keys dropped');
    ok(v.value.inputs.find((i) => i.key === 'length')?.source === 'user', 'number from user text stays "user" (4,2 → 4.2)');
    ok(v.value.inputs.find((i) => i.key === 'width')?.source === 'ai_estimate', 'number absent from text downgraded to ai_estimate');
  }
  ok(!validateAiResult({ ...base, mode: 'hack' }).ok, 'unknown mode rejected');
  ok(!validateAiResult('x').ok, 'non-object rejected');
  const w = validateAiResult({ ...base, work_type: 'teleport', safety_flags: ['gas', 'fun'], summary: 'x'.repeat(5000) });
  ok(w.ok && w.value.work_type === 'other' && w.value.safety_flags.join() === 'gas' && w.value.summary.length === 600, 'enums sanitised, strings clamped');
}

// ---- limits, pricing, privacy ----
ok(checkLimits('none', { lastMinute: 0, today: 0, monthCostMicros: 0 }).ok === false, 'no subscription → blocked');
ok(checkLimits('pro', { lastMinute: 6, today: 0, monthCostMicros: 0 }).ok === false, 'per-minute limit');
ok(checkLimits('pro', { lastMinute: 0, today: 150, monthCostMicros: 0 }).ok === false, 'daily limit');
ok(checkLimits('pro', { lastMinute: 0, today: 0, monthCostMicros: 2_000_000 }).ok === false, 'monthly budget');
ok(checkLimits('pro', { lastMinute: 1, today: 10, monthCostMicros: 1000 }).ok === true, 'normal pro use allowed');
ok(planFromSubscription('active') === 'pro' && planFromSubscription('trialing') === 'trial' && planFromSubscription('canceled') === 'none', 'plan mapping');
ok(planFromSubscription('trialing', '2999-01-01T00:00:00Z') === 'trial', 'running app trial → trial limits');
ok(planFromSubscription('trialing', '2020-01-01T00:00:00Z') === 'none', 'expired app trial (status never flipped) → no AI');
ok(planFromSubscription('trialing', null) === 'none', 'trialing without end date → no AI');
ok(costMicros('gpt-5-mini', 1_000_000, 0) === 250_000, 'gpt-5-mini input price');
ok(Object.entries(MODEL_PRICES_USD_PER_M).every(([m]) => costMicros('unknown-model', 1000, 1000) >= costMicros(m, 1000, 1000)), 'unknown model priced at the most expensive known rate');
ok(costMicros('gpt-6-luna-2026-10-01', 1_000_000, 0) === 50_000, 'dated snapshot priced as its base model');
ok(checkImageDataUrl('data:image/png;base64,AAAA').ok, 'png data url ok');
ok(!checkImageDataUrl('data:text/html;base64,AAAA').ok, 'non-image mime rejected');
ok(!checkImageDataUrl('https://evil.example/x.png').ok, 'remote URL rejected (no SSRF)');
ok(!checkImageDataUrl(`data:image/jpeg;base64,${'A'.repeat(6_000_000)}`).ok, '>4MB image rejected');
const red = redactPII('Клієнт ivan@mail.com, тел +34 600 123 456, IBAN ES91 2100 0418 4502 0005 1332, площа 25 м2');
ok(!red.includes('ivan@') && !red.includes('600 123') && !red.includes('2100 0418') && red.includes('25 м2'), `PII redacted, numbers kept: ${red}`);

// ---- router with fake provider ----
class FakeProvider implements AiProvider {
  name = 'fake';
  model = 'gpt-5-mini';
  last?: AiRequest;
  constructor(private behaviour: 'ok' | 'timeout' | 'bad' | 'wrongmode') {}
  async complete(req: AiRequest) {
    this.last = req;
    if (this.behaviour === 'timeout') throw new AiProviderError('timeout', 't');
    const model = req.model ?? this.model; // like OpenAI: the response names the model that ran
    if (this.behaviour === 'bad') return { json: { nope: 1 }, model, inputTokens: 10, outputTokens: 5 };
    const json = { ...base, mode: this.behaviour === 'wrongmode' ? 'consult' : 'calculator', missing: [{ key: 'thickness', question: 'Яка товщина?' }] };
    return { json, model, inputTokens: 1000, outputTokens: 200 };
  }
}
const pro = { lastMinute: 0, today: 0, monthCostMicros: 0 };
async function run(input: Record<string, unknown>, behaviour: ConstructorParameters<typeof FakeProvider>[0] = 'ok', plan: 'pro' | 'none' = 'pro', counters = pro) {
  const usage: UsageRecord[] = [];
  const provider = new FakeProvider(behaviour);
  const out = await handleAiRequest(input, { provider, plan, counters, recordUsage: async (u) => void usage.push(u) });
  return { out, usage, provider };
}
{
  let r = await run({});
  ok(r.out.status === 400 && r.usage.length === 0 && !r.provider.last, 'empty request → 400, no AI call');
  r = await run({ text: 'x', images: Array(5).fill('data:image/png;base64,AAAA') });
  ok(r.out.status === 400, 'too many images → 400');
  r = await run({ text: 'x', mode: 'evil' });
  ok(r.out.status === 400, 'bad mode → 400');
  r = await run({ text: 'стяжка 20 м2' }, 'ok', 'none');
  ok(r.out.status === 402 && !r.provider.last, 'no subscription → 402, no AI call');
  r = await run({ text: 'стяжка 20 м2' }, 'ok', 'pro', { lastMinute: 99, today: 0, monthCostMicros: 0 });
  ok(r.out.status === 429, 'rate limited → 429');
  r = await run({ text: 'Стяжка 20 м2, клієнт ivan@mail.com', mode: 'calculator' });
  ok(r.out.status === 200, 'ok path → 200');
  ok(r.usage.length === 1 && r.usage[0].status === 'ok' && r.usage[0].cost_micros === costMicros(DEFAULT_MODELS.economy, 1000, 200), 'usage recorded with cost');
  const sent = r.provider.last?.messages.map((m) => m.text).join('\n') || '';
  ok(!sent.includes('ivan@mail.com'), 'email not sent to provider');
  ok((r.provider.last?.jsonSchema as { additionalProperties?: boolean }).additionalProperties === false, 'strict JSON schema passed to provider');
  if (r.out.status === 200) ok(r.out.body.result.missing[0]?.key === 'thickness', 'missing dimensions returned to client');
  r = await run({ text: 'x', mode: 'calculator' }, 'wrongmode');
  ok(r.out.status === 200 && r.out.body.result.mode === 'calculator', 'caller-chosen mode wins');
  r = await run({ text: 'x' }, 'timeout');
  ok(r.out.status === 504 && r.usage[0]?.status === 'timeout', 'timeout → 504 and logged');
  r = await run({ text: 'x' }, 'bad');
  ok(r.out.status === 502 && r.usage[0]?.status === 'invalid_output', 'invalid model output → 502 and logged');
}

// ---- OpenAI provider with fake fetch ----
{
  let captured: { url: string; body: Record<string, unknown>; auth: string } | null = null;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    captured = { url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).Authorization) };
    return new Response(JSON.stringify({ model: 'gpt-5-mini', choices: [{ message: { content: JSON.stringify(base) } }], usage: { prompt_tokens: 11, completion_tokens: 7 } }), { status: 200 });
  }) as unknown as typeof fetch;
  const p = new OpenAiProvider('sk-test', 'gpt-5-mini', fakeFetch);
  const res = await p.complete({ messages: [{ role: 'user', text: 'hi', images: ['data:image/png;base64,AAAA'] }], jsonSchema: { type: 'object' }, schemaName: 'n', maxOutputTokens: 10, timeoutMs: 1000 });
  ok(res.inputTokens === 11 && res.outputTokens === 7, 'provider parses usage');
  const c = captured as unknown as { url: string; body: Record<string, any>; auth: string };
  ok(c.url.endsWith('/v1/chat/completions') && c.auth === 'Bearer sk-test', 'provider calls OpenAI with key on server');
  ok(c.body.response_format?.json_schema?.strict === true, 'structured output strict');
  ok(Array.isArray(c.body.messages[0].content) && c.body.messages[0].content[1].type === 'image_url', 'image sent as image_url part');

  const p500 = new OpenAiProvider('k', 'm', (async () => new Response('secret prompt echo', { status: 500 })) as unknown as typeof fetch);
  try { await p500.complete({ messages: [], jsonSchema: {}, schemaName: 'n', maxOutputTokens: 1, timeoutMs: 1000 }); ok(false, '500 should throw'); }
  catch (e) { ok(e instanceof AiProviderError && e.code === 'upstream' && !String(e.message).includes('secret'), 'upstream error without echoing body'); }

  const slow = new OpenAiProvider('k', 'm', ((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal?.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))))) as unknown as typeof fetch);
  try { await slow.complete({ messages: [], jsonSchema: {}, schemaName: 'n', maxOutputTokens: 1, timeoutMs: 50 }); ok(false, 'timeout should throw'); }
  catch (e) { ok(e instanceof AiProviderError && e.code === 'timeout', 'timeout enforced'); }
}

// ---- owner-wide AI budget: server-side stop ----
{
  const provider = new FakeProvider('ok');
  const usage: UsageRecord[] = [];
  const out = await handleAiRequest({ mode: 'calculator', text: 'x' }, { provider, plan: 'pro', counters: pro, globalBlocked: true, recordUsage: async (u) => void usage.push(u) });
  ok(out.status === 429 && 'error' in out.body && out.body.error === 'global_budget' && !provider.last && usage.length === 0, 'global budget reached → 429, model not called');
}

// ---- per-client quotas from app_config.plan_limits (+ packs) ----
{
  const run = async (quota: Parameters<typeof handleAiRequest>[1]['quota']) => {
    const provider = new FakeProvider('ok');
    const out = await handleAiRequest({ mode: 'calculator', text: 'x' }, { provider, plan: 'pro', counters: pro, quota, recordUsage: async () => {} });
    return { out, called: Boolean(provider.last) };
  };
  const full = await run({ ai_requests: { used: 200, limit: 200 }, receipt_scans: { used: 0, limit: 50 } });
  ok(full.out.status === 429 && 'error' in full.out.body && full.out.body.error === 'quota_ai' && !full.called, '200 of 200 AI requests used → 429 quota_ai, model not called');
  ok((await run({ ai_requests: { used: 199, limit: 200 } })).out.status === 200, '199 of 200 → allowed');
  ok((await run({ ai_requests: { used: 5000, limit: null } })).out.status === 200, 'no quota configured for the plan → allowed');
  ok((await run({ ai_requests: { used: 0, limit: 200 }, receipt_scans: { used: 50, limit: 50 } })).out.status === 200, 'receipt quota does not block other AI');
  const budget = await run({ ai_budget_micros: { used: 0, limit: 500_000 } });
  ok(budget.out.status === 200, 'owner budget above spend → allowed');
  const over = await handleAiRequest({ mode: 'calculator', text: 'x' }, { provider: new FakeProvider('ok'), plan: 'pro', counters: { ...pro, monthCostMicros: 600_000 }, quota: { ai_budget_micros: { used: 600_000, limit: 500_000 } }, recordUsage: async () => {} });
  ok(over.status === 429 && 'error' in over.body && over.body.error === 'budget', 'owner-set client budget ($0.50) overrides the built-in $1.50');
}

// ---- prices from app_config.ai_prices override the built-in table ----
{
  const { costMicros: cm, sanitizePrices } = await import('../supabase/functions/_shared/ai/pricing.ts');
  const prices = sanitizePrices({ 'gpt-6-luna': { input: 0.1, output: 0.5 }, bad: { input: -1, output: 2 }, junk: 'x', nan: { input: 'a', output: 1 } });
  ok(Object.keys(prices).join() === 'gpt-6-luna', 'owner price table: only valid non-negative entries kept');
  ok(cm('gpt-6-luna', 1_000_000, 0) === 50_000 && cm('gpt-6-luna', 1_000_000, 0, prices) === 100_000, 'owner price overrides built-in ($0.05 → $0.10 per 1M input)');
  ok(cm('gpt-6-luna-2027-01-01', 0, 1_000_000, prices) === 500_000, 'override also applies to dated snapshots');
  ok(cm('gpt-6.1-terra', 1_000_000, 0, prices) === 500_000, 'models not in the owner table keep built-in price');
  const usage: UsageRecord[] = [];
  await handleAiRequest({ mode: 'calculator', text: 'x' }, { provider: new FakeProvider('ok'), plan: 'pro', counters: pro, prices: { [DEFAULT_MODELS.economy]: { input: 1, output: 1 } }, recordUsage: async (u) => void usage.push(u) });
  ok(usage[0]?.cost_micros === 1200, 'router records cost with the owner price (1000 in + 200 out tokens × $1/1M)');
}

// ---- overload protection: concurrency slots ----
{
  const held = new Set<string>();
  let n = 0;
  const slots = (cap: number) => ({
    acquire: async () => (held.size >= cap ? null : (held.add(`s${++n}`), `s${n}`)),
    release: async (s: string) => void held.delete(s),
  });
  const busyProvider = new FakeProvider('ok');
  held.add('other');
  const busy = await handleAiRequest({ mode: 'calculator', text: 'x' }, { provider: busyProvider, plan: 'pro', counters: pro, slots: slots(1), recordUsage: async () => {} });
  ok(busy.status === 503 && 'error' in busy.body && busy.body.error === 'busy' && !busyProvider.last, 'service at capacity → 503 busy, model not called');
  held.clear();
  const okRun = await handleAiRequest({ mode: 'calculator', text: 'x' }, { provider: new FakeProvider('ok'), plan: 'pro', counters: pro, slots: slots(1), recordUsage: async () => {} });
  ok(okRun.status === 200 && held.size === 0, 'slot released after a successful answer');
  const failRun = await handleAiRequest({ mode: 'calculator', text: 'x' }, { provider: new FakeProvider('timeout'), plan: 'pro', counters: pro, slots: slots(1), recordUsage: async () => {} });
  ok(failRun.status >= 500 && held.size === 0, 'slot released after an upstream error too');
}

// ---- AI Router: cheapest model that fits the task ----
{
  const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(400);
  ok(chooseTier({ mode: 'calculator', textLength: 40, imageCount: 0 }).tier === 'economy', 'simple text → economy');
  ok(chooseTier({ mode: null, textLength: 1500, imageCount: 0 }).tier === 'economy', 'long text without a professional mode → economy');
  ok(chooseTier({ mode: 'photo', textLength: 0, imageCount: 2 }).tier === 'vision', 'photos → vision');
  ok(chooseTier({ mode: 'estimate', textLength: 500, imageCount: 0 }).tier === 'pro', 'long estimate → pro');
  ok(chooseTier({ mode: 'estimate', textLength: 120, imageCount: 0 }).tier === 'economy', 'short estimate → economy');
  ok(chooseTier({ mode: 'consult', textLength: 600, imageCount: 1 }).tier === 'vision', 'images win over length (vision handles both)');

  const simple = await run({ mode: 'calculator', text: 'стяжка 20 м2' });
  ok(simple.provider.last?.model === DEFAULT_MODELS.economy && simple.usage[0].tier === 'economy' && simple.usage[0].model === DEFAULT_MODELS.economy, 'router sends simple task to economy model and records the tier');
  ok(simple.provider.last?.maxOutputTokens === TIER_MAX_OUTPUT_TOKENS.economy, 'economy output cap applied');
  ok(simple.usage[0].cost_micros === costMicros(DEFAULT_MODELS.economy, 1000, 200), 'cost priced by the model that ran');
  const photo = await run({ mode: 'photo', text: 'що тут?', images: [IMG] });
  ok(photo.provider.last?.model === DEFAULT_MODELS.vision && photo.usage[0].tier === 'vision', 'photo → vision model');
  const long = await run({ mode: 'estimate', text: 'Кошторис на ремонт квартири: '.padEnd(450, 'x') });
  ok(long.provider.last?.model === DEFAULT_MODELS.pro && long.provider.last?.maxOutputTokens === TIER_MAX_OUTPUT_TOKENS.pro, 'long estimate → pro model with larger cap');

  const env = modelsFromEnv((k) => ({ AI_MODEL_ECONOMY: 'gpt-6-luna-2026-10-01', AI_MODEL_VISION: 'bad model; drop', AI_MODEL_PRO: '' } as Record<string, string>)[k]);
  ok(env.economy === 'gpt-6-luna-2026-10-01' && env.vision === DEFAULT_MODELS.vision && env.pro === DEFAULT_MODELS.pro, 'secrets override models; invalid/empty values fall back');
  ok(Object.values(DEFAULT_MODELS).every((m) => !/^gpt-(5|4)/.test(m) && m in MODEL_PRICES_USD_PER_M), 'defaults are current, priced models (gpt-5*/gpt-4* are being shut down)');
  const priceOut = (m: string) => MODEL_PRICES_USD_PER_M[m].output;
  ok(priceOut(DEFAULT_MODELS.economy) < priceOut(DEFAULT_MODELS.vision) && priceOut(DEFAULT_MODELS.vision) < priceOut(DEFAULT_MODELS.pro), 'tiers ordered by price');
  ok(!Object.values(DEFAULT_MODELS).some((m) => m.includes('astra')), 'flagship model never used by default');
}

if (failed) {
  console.error(`\n${failed} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`\nAll AI core checks passed (${passed})`);
