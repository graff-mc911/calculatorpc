// Core of ai-router without Deno APIs: testable with a fake provider and fake usage store.
import { AI_RESULT_JSON_SCHEMA, AI_MODES, validateAiResult, type AiMode, type AiResult } from './schema.ts';
import { AI_TIMEOUT_MS, MAX_IMAGES, MAX_TEXT_CHARS, checkImageDataUrl, checkLimits, checkQuota, type Plan, type AiSlots, type QuotaState, type UsageCounters } from './limits.ts';
import { costMicros, type PriceTable } from './pricing.ts';
import { chooseTier, DEFAULT_MODELS, TIER_MAX_OUTPUT_TOKENS, type Tier } from './models.ts';
import { redactPII } from './privacy.ts';
import { systemPrompt } from './prompt.ts';
import { AiProviderError, type AiProvider } from './provider.ts';

export type RouterInput = {
  mode?: unknown;
  text?: unknown;
  images?: unknown;
  language?: unknown;
  units?: unknown;
};

export type UsageRecord = {
  mode: AiMode | 'unknown';
  model: string;
  tier: Tier;
  input_tokens: number;
  output_tokens: number;
  cost_micros: number;
  status: 'ok' | 'invalid_output' | 'timeout' | 'upstream_error';
  latency_ms: number;
  image_count: number;
};

export type RouterDeps = {
  provider: AiProvider;
  plan: Plan;
  counters: UsageCounters;
  recordUsage: (u: UsageRecord) => Promise<void>;
  /** Model per tier (secrets AI_MODEL_*); defaults in models.ts. */
  models?: Record<Tier, string>;
  /** Owner-wide AI budget (app_config.budget): when blocked, no model is called for anyone. */
  globalBlocked?: boolean;
  /** Per-client monthly quotas from app_config.plan_limits (+ packs); absent → only the built-in limits. */
  quota?: QuotaState | null;
  /** Overload protection (ai_acquire_slot / ai_release_slot): null from acquire → 503 busy, model not called. */
  slots?: AiSlots;
  /** Owner-edited model prices (app_config.ai_prices), $ per 1M tokens; override pricing.ts. */
  prices?: PriceTable;
  now?: () => number;
};

export type RouterOutput =
  | { status: 200; body: { result: AiResult; usage: { input_tokens: number; output_tokens: number } } }
  | { status: 400 | 402 | 429 | 502 | 503 | 504; body: { error: string } };

export async function handleAiRequest(input: RouterInput, deps: RouterDeps): Promise<RouterOutput> {
  const now = deps.now ?? (() => Date.now());

  // ---- validate request ----
  const mode = input.mode == null ? null : (AI_MODES as readonly string[]).includes(String(input.mode)) ? (input.mode as AiMode) : undefined;
  if (mode === undefined) return { status: 400, body: { error: 'bad_mode' } };
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (text.length > MAX_TEXT_CHARS) return { status: 400, body: { error: 'text_too_long' } };
  const images = Array.isArray(input.images) ? input.images : [];
  if (images.length > MAX_IMAGES) return { status: 400, body: { error: 'too_many_images' } };
  for (const img of images) {
    const c = checkImageDataUrl(img);
    if (!c.ok) return { status: 400, body: { error: c.error } };
  }
  if (!text && images.length === 0) return { status: 400, body: { error: 'empty_request' } };
  const language = typeof input.language === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(input.language) ? input.language : 'uk';
  const units = input.units === 'imperial' ? 'imperial' : 'metric';

  // ---- limits ----
  const lim = checkLimits(deps.plan, deps.counters, deps.quota?.ai_budget_micros?.limit);
  if (!lim.ok) return { status: lim.reason === 'no_subscription' ? 402 : 429, body: { error: lim.reason } };
  const quota = checkQuota('ai', deps.quota);
  if (!quota.ok) return { status: 429, body: { error: quota.reason } };
  if (deps.globalBlocked) return { status: 429, body: { error: 'global_budget' } };
  const slot = deps.slots ? await deps.slots.acquire() : null;
  if (deps.slots && !slot) return { status: 503, body: { error: 'busy' } };

  // ---- call model ----
  const safeText = redactPII(text);
  const { tier } = chooseTier({ mode, textLength: text.length, imageCount: images.length });
  const model = (deps.models ?? DEFAULT_MODELS)[tier];
  const started = now();
  let usage: UsageRecord = {
    mode: mode ?? 'unknown',
    model,
    tier,
    input_tokens: 0,
    output_tokens: 0,
    cost_micros: 0,
    status: 'ok',
    latency_ms: 0,
    image_count: images.length,
  };
  try {
    const res = await deps.provider.complete({
      model,
      schemaName: 'maistro_result',
      jsonSchema: AI_RESULT_JSON_SCHEMA as unknown as Record<string, unknown>,
      maxOutputTokens: TIER_MAX_OUTPUT_TOKENS[tier],
      timeoutMs: AI_TIMEOUT_MS,
      messages: [
        { role: 'system', text: systemPrompt({ mode, language, units }) },
        { role: 'user', text: safeText || '(photo only)', images: images as string[] },
      ],
    });
    usage = {
      ...usage,
      model: res.model,
      input_tokens: res.inputTokens,
      output_tokens: res.outputTokens,
      // price by the model actually billed (dated snapshot) — falls back to the requested one
      cost_micros: costMicros(res.model || model, res.inputTokens, res.outputTokens, deps.prices),
      latency_ms: now() - started,
    };
    const v = validateAiResult(res.json, text);
    if (!v.ok) {
      await deps.recordUsage({ ...usage, status: 'invalid_output' });
      return { status: 502, body: { error: 'invalid_ai_output' } };
    }
    if (mode && v.value.mode !== mode) v.value.mode = mode; // caller-chosen mode wins
    await deps.recordUsage({ ...usage, mode: v.value.mode });
    return { status: 200, body: { result: v.value, usage: { input_tokens: res.inputTokens, output_tokens: res.outputTokens } } };
  } catch (e) {
    const code = e instanceof AiProviderError ? e.code : 'upstream';
    await deps.recordUsage({ ...usage, status: code === 'timeout' ? 'timeout' : 'upstream_error', latency_ms: now() - started });
    return code === 'timeout' ? { status: 504, body: { error: 'ai_timeout' } } : { status: 502, body: { error: 'ai_unavailable' } };
  } finally {
    if (slot && deps.slots) await deps.slots.release(slot).catch(() => {});
  }
}
