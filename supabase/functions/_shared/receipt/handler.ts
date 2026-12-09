// recognize-receipt core without Deno APIs: same limits, usage accounting and provider as ai-router.
import { AI_TIMEOUT_MS, checkImageDataUrl, checkLimits, checkQuota, type Plan, type AiSlots, type QuotaState, type UsageCounters } from '../ai/limits.ts';
import { costMicros, type PriceTable } from '../ai/pricing.ts';
import { AiProviderError, type AiProvider } from '../ai/provider.ts';
import type { UsageRecord } from '../ai/router.ts';
import { DEFAULT_MODELS, TIER_MAX_OUTPUT_TOKENS, type Tier } from '../ai/models.ts';
import { RECEIPT_JSON_SCHEMA, normalizeReceipt, receiptPrompt, toLegacyPayload } from './receipt.ts';

export type ReceiptDeps = {
  provider: AiProvider;
  plan: Plan;
  counters: UsageCounters;
  recordUsage: (u: UsageRecord) => Promise<void>;
  today: string;
  /** Receipts always use the vision tier. */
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

export type ReceiptOutput =
  | { status: 200; body: { ok: true; data: ReturnType<typeof toLegacyPayload> } }
  | { status: 400 | 402 | 429 | 502 | 503 | 504; body: { error: string } };

export async function handleReceiptRequest(input: Record<string, unknown>, deps: ReceiptDeps): Promise<ReceiptOutput> {
  const now = deps.now ?? (() => Date.now());
  // Only inline images: a client-supplied URL would make the model fetch arbitrary addresses.
  if (input.imageUrl) return { status: 400, body: { error: 'image_url_not_allowed' } };
  const raw = typeof input.imageBase64 === 'string' ? input.imageBase64 : '';
  if (!raw) return { status: 400, body: { error: 'image_required' } };
  const dataUrl = raw.startsWith('data:') ? raw : `data:${String(input.mimeType || 'image/jpeg')};base64,${raw}`;
  const img = checkImageDataUrl(dataUrl);
  if (!img.ok) return { status: 400, body: { error: img.error } };

  const lim = checkLimits(deps.plan, deps.counters, deps.quota?.ai_budget_micros?.limit);
  if (!lim.ok) return { status: lim.reason === 'no_subscription' ? 402 : 429, body: { error: lim.reason } };
  const quota = checkQuota('receipt', deps.quota);
  if (!quota.ok) return { status: 429, body: { error: quota.reason } };
  if (deps.globalBlocked) return { status: 429, body: { error: 'global_budget' } };
  const slot = deps.slots ? await deps.slots.acquire() : null;
  if (deps.slots && !slot) return { status: 503, body: { error: 'busy' } };

  const model = (deps.models ?? DEFAULT_MODELS).vision;
  const started = now();
  let usage: UsageRecord = {
    mode: 'receipt',
    model,
    tier: 'vision',
    input_tokens: 0,
    output_tokens: 0,
    cost_micros: 0,
    status: 'ok',
    latency_ms: 0,
    image_count: 1,
  };
  try {
    const res = await deps.provider.complete({
      model,
      schemaName: 'maistro_receipt',
      jsonSchema: RECEIPT_JSON_SCHEMA as unknown as Record<string, unknown>,
      maxOutputTokens: TIER_MAX_OUTPUT_TOKENS.vision,
      timeoutMs: AI_TIMEOUT_MS,
      imageDetail: 'high',
      messages: [
        { role: 'system', text: receiptPrompt(deps.today) },
        { role: 'user', text: 'Extract this receipt.', images: [dataUrl] },
      ],
    });
    usage = {
      ...usage,
      model: res.model,
      input_tokens: res.inputTokens,
      output_tokens: res.outputTokens,
      cost_micros: costMicros(res.model || model, res.inputTokens, res.outputTokens, deps.prices),
      latency_ms: now() - started,
    };
    const n = normalizeReceipt(res.json, deps.today);
    if (!n) {
      await deps.recordUsage({ ...usage, status: 'invalid_output' });
      return { status: 502, body: { error: 'invalid_ai_output' } };
    }
    await deps.recordUsage(usage);
    return { status: 200, body: { ok: true, data: toLegacyPayload(n.receipt, n.warnings) } };
  } catch (e) {
    const code = e instanceof AiProviderError ? e.code : 'upstream';
    await deps.recordUsage({ ...usage, status: code === 'timeout' ? 'timeout' : 'upstream_error', latency_ms: now() - started });
    return code === 'timeout' ? { status: 504, body: { error: 'ai_timeout' } } : { status: 502, body: { error: 'ai_unavailable' } };
  } finally {
    if (slot && deps.slots) await deps.slots.release(slot).catch(() => {});
  }
}
