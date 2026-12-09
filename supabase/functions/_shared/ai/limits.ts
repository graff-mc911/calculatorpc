// Abuse/cost limits. Pure function: the caller supplies counters read from ai_usage.

export type Plan = 'pro' | 'trial' | 'none';

export const AI_LIMITS: Record<Plan, { perMinute: number; perDay: number; monthlyBudgetMicros: number }> = {
  // 10 €/month plan: hard cap of $1.50 AI cost per user per month (ТЗ target ≤ 1.50 €; $1 ≤ €1 while
  // the euro trades above the dollar). Standard use is modelled at ~$0.8 in scripts/verify-ai-costs.mts.
  pro: { perMinute: 6, perDay: 150, monthlyBudgetMicros: 1_500_000 },
  trial: { perMinute: 4, perDay: 30, monthlyBudgetMicros: 300_000 },
  none: { perMinute: 0, perDay: 0, monthlyBudgetMicros: 0 },
};

export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // decoded
export const MAX_TEXT_CHARS = 2000;
export const AI_TIMEOUT_MS = 45_000;

export type UsageCounters = { lastMinute: number; today: number; monthCostMicros: number };

/** plan_quota_state() from migration 20261209120000: limits from app_config.plan_limits (+ packs). null = no quota. */
export type QuotaState = {
  plan?: string;
  ai_requests?: { used: number; limit: number | null };
  receipt_scans?: { used: number; limit: number | null };
  ai_budget_micros?: { used: number; limit: number | null };
};

/** Concurrency slots held while a model call runs (migration 20261209130002_ai_capacity). */
export type AiSlots = { acquire: () => Promise<string | null>; release: (slot: string) => Promise<void> };

/** Monthly request quota (owner-configured). kind 'ai' → ai-router modes, 'receipt' → receipt scans. */
export function checkQuota(kind: 'ai' | 'receipt', q: QuotaState | null | undefined): { ok: true } | { ok: false; reason: 'quota_ai' | 'quota_receipts' } {
  const entry = kind === 'ai' ? q?.ai_requests : q?.receipt_scans;
  if (!entry || entry.limit === null || entry.limit === undefined) return { ok: true };
  if (Number(entry.used) >= Number(entry.limit)) return { ok: false, reason: kind === 'ai' ? 'quota_ai' : 'quota_receipts' };
  return { ok: true };
}

export function checkLimits(
  plan: Plan,
  c: UsageCounters,
  /** Owner-configured monthly AI budget per client (app_config.plan_limits.<plan>.ai_budget_usd); default AI_LIMITS. */
  budgetMicrosOverride?: number | null,
): { ok: true } | { ok: false; reason: 'no_subscription' | 'rate_minute' | 'rate_day' | 'budget' } {
  const base = AI_LIMITS[plan];
  const l = budgetMicrosOverride != null && budgetMicrosOverride >= 0 ? { ...base, monthlyBudgetMicros: budgetMicrosOverride } : base;
  if (l.perDay === 0) return { ok: false, reason: 'no_subscription' };
  if (c.lastMinute >= l.perMinute) return { ok: false, reason: 'rate_minute' };
  if (c.today >= l.perDay) return { ok: false, reason: 'rate_day' };
  if (c.monthCostMicros >= l.monthlyBudgetMicros) return { ok: false, reason: 'budget' };
  return { ok: true };
}

export function planFromSubscription(status: string | null | undefined, trialEnd?: string | null, now = new Date()): Plan {
  if (status === 'active' || status === 'past_due') return 'pro';
  // The app trial row keeps status 'trialing' after it ends (no Stripe event flips it) → check the date.
  // trialEnd === undefined: legacy callers that do not read the column.
  if (status === 'trialing') {
    if (trialEnd === undefined) return 'trial';
    return trialEnd && new Date(trialEnd).getTime() > now.getTime() ? 'trial' : 'none';
  }
  return 'none';
}

/** Validate a data: URL image and return its decoded size, or an error code. */
export function checkImageDataUrl(s: unknown): { ok: true; bytes: number; mime: string } | { ok: false; error: string } {
  if (typeof s !== 'string') return { ok: false, error: 'image_not_string' };
  const m = s.match(/^data:(image\/(?:jpeg|png|webp|heic|heif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return { ok: false, error: 'image_bad_format' };
  const b64 = m[2];
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (bytes > MAX_IMAGE_BYTES) return { ok: false, error: 'image_too_large' };
  return { ok: true, bytes, mime: m[1] };
}
