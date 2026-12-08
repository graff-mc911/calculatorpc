// MAISTRO PRO billing — pure logic shared by the Stripe Edge Functions and unit-tested in Node
// (scripts/verify-billing.mts). No Stripe SDK or Deno APIs here: callers inject them.

export type PlanId = 'pro' | 'monthly' | 'yearly';

/** What the app sells now. monthly/yearly are legacy plans: existing subscribers keep access. */
export const SELLING_PLAN: PlanId = 'pro';
export const PRO_PRICE_EUR_CENTS = 1000; // 10 € / month — shown in the UI; the Stripe Price is the source of truth

export const PRICE_ENV: Record<PlanId, string> = {
  pro: 'STRIPE_PRICE_PRO',
  monthly: 'STRIPE_PRICE_MONTHLY',
  yearly: 'STRIPE_PRICE_YEARLY',
};

export type Env = (name: string) => string | undefined;

export function isPlanId(v: unknown): v is PlanId {
  return v === 'pro' || v === 'monthly' || v === 'yearly';
}

/** Test mode first: a live key is refused unless the owner explicitly sets STRIPE_ALLOW_LIVE=true. */
export function stripeKeyCheck(env: Env): { ok: true; mode: 'test' | 'live'; key: string } | { ok: false; error: string } {
  const key = env('STRIPE_SECRET_KEY') ?? '';
  if (!key) return { ok: false, error: 'stripe_not_configured' };
  if (key.startsWith('sk_test_') || key.startsWith('rk_test_')) return { ok: true, mode: 'test', key };
  if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) {
    return env('STRIPE_ALLOW_LIVE') === 'true' ? { ok: true, mode: 'live', key } : { ok: false, error: 'live_mode_not_approved' };
  }
  return { ok: false, error: 'stripe_key_invalid' };
}

export function priceForPlan(plan: PlanId, env: Env): string | null {
  return env(PRICE_ENV[plan]) || null;
}

export function planForPrice(priceId: string | null | undefined, env: Env, fallback?: string | null): PlanId | null {
  if (priceId) {
    for (const p of Object.keys(PRICE_ENV) as PlanId[]) if (env(PRICE_ENV[p]) === priceId) return p;
  }
  return isPlanId(fallback) ? fallback : null;
}

/**
 * The app gives every new user a 30-day trial (DB trigger). When such a user subscribes during the
 * trial, Stripe must not charge before the trial ends, and must not add a second free month.
 * Returns a unix timestamp for Stripe `subscription_data.trial_end`, or undefined (charge now).
 * Stripe requires trial_end ≥ 48 h in the future.
 */
export function checkoutTrialEnd(appTrialEnd: string | null | undefined, hasStripeSubscription: boolean, now = new Date()): number | undefined {
  if (hasStripeSubscription || !appTrialEnd) return undefined;
  const end = new Date(appTrialEnd).getTime();
  if (!Number.isFinite(end)) return undefined;
  if (end - now.getTime() < 48 * 3600 * 1000) return undefined;
  return Math.floor(end / 1000);
}

/** Who may start a new checkout: nobody with a live Stripe subscription (no double billing). */
export function canStartCheckout(row: { status?: string | null; stripe_subscription_id?: string | null } | null): boolean {
  if (!row?.stripe_subscription_id) return true; // no Stripe subscription yet (incl. app trial)
  return !['active', 'trialing', 'past_due', 'unpaid', 'incomplete'].includes(String(row.status));
}

/** Access rule used by the UI (the server's AI limits use the same statuses). */
export function hasProAccess(row: { status?: string | null; trial_end?: string | null } | null, now = new Date()): boolean {
  if (!row) return false;
  if (row.status === 'active' || row.status === 'past_due') return true;
  if (row.status === 'trialing') return !!row.trial_end && new Date(row.trial_end).getTime() > now.getTime();
  return false;
}

// ------------------------------------------------------------------ webhook

export type StripeSubscriptionLike = {
  id: string;
  customer: string | { id: string };
  status: string;
  cancel_at_period_end?: boolean | null;
  current_period_end?: number | null;
  trial_end?: number | null;
  metadata?: Record<string, string> | null;
  items?: { data?: Array<{ price?: { id?: string } | null; current_period_end?: number | null }> } | null;
};

export type StripeEventLike = {
  id: string;
  type: string;
  created: number;
  data: { object: Record<string, unknown> };
};

export type SubscriptionRow = {
  user_id: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  stripe_price_id: string | null;
  status: string;
  plan: PlanId | null;
  current_period_end: string | null;
  trial_end: string | null;
  cancel_at_period_end: boolean;
  updated_at: string;
};

const iso = (unix: number | null | undefined) => (unix ? new Date(unix * 1000).toISOString() : null);
const idOf = (v: unknown): string | null => (typeof v === 'string' ? v : v && typeof v === 'object' && 'id' in v ? String((v as { id: unknown }).id) : null);

export function subscriptionRow(sub: StripeSubscriptionLike, userId: string, env: Env, now = new Date()): SubscriptionRow {
  const item = sub.items?.data?.[0];
  const priceId = item?.price?.id ?? null;
  return {
    user_id: userId,
    stripe_customer_id: idOf(sub.customer) ?? '',
    stripe_subscription_id: sub.id,
    stripe_price_id: priceId,
    status: sub.status,
    plan: planForPrice(priceId, env, sub.metadata?.plan),
    // newer API versions moved current_period_end onto the item
    current_period_end: iso(sub.current_period_end ?? item?.current_period_end ?? null),
    trial_end: iso(sub.trial_end ?? null),
    cancel_at_period_end: !!sub.cancel_at_period_end,
    updated_at: now.toISOString(),
  };
}

export type WebhookDeps = {
  env: Env;
  /** Atomically record the event id. false = already processed or being processed now. */
  claimEvent(id: string, type: string): Promise<boolean>;
  finishEvent(id: string, ok: boolean, error?: string): Promise<void>;
  /** Current state from Stripe — makes handling independent of delivery order. */
  retrieveSubscription(id: string): Promise<StripeSubscriptionLike>;
  userIdForCustomer(customerId: string): Promise<string | null>;
  upsertSubscription(row: SubscriptionRow): Promise<void>;
  now?: () => Date;
};

export const HANDLED_EVENTS = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
] as const;

export type WebhookResult = { status: number; body: string };

/** Stripe retries on non-2xx, so: 200 for done/duplicate/ignored, 500 to ask for a retry. */
export async function handleStripeEvent(event: StripeEventLike, deps: WebhookDeps): Promise<WebhookResult> {
  if (!(HANDLED_EVENTS as readonly string[]).includes(event.type)) return { status: 200, body: 'ignored' };
  if (!(await deps.claimEvent(event.id, event.type))) return { status: 200, body: 'duplicate' };
  try {
    const obj = event.data.object;
    let subscriptionId: string | null = null;
    let userHint: string | null = null;

    if (event.type === 'checkout.session.completed') {
      if (obj.mode !== 'subscription') {
        await deps.finishEvent(event.id, true);
        return { status: 200, body: 'ignored' };
      }
      subscriptionId = idOf(obj.subscription);
      const md = (obj.metadata ?? {}) as Record<string, string>;
      userHint = md.supabase_user_id || (typeof obj.client_reference_id === 'string' ? obj.client_reference_id : null);
    } else if (event.type.startsWith('customer.subscription.')) {
      subscriptionId = idOf(obj.id);
    } else {
      // invoice.*: the subscription id moved between API versions
      subscriptionId =
        idOf(obj.subscription) ??
        idOf((obj.parent as { subscription_details?: { subscription?: unknown } } | undefined)?.subscription_details?.subscription);
    }
    if (!subscriptionId) {
      await deps.finishEvent(event.id, true);
      return { status: 200, body: 'no_subscription' };
    }

    const sub = await deps.retrieveSubscription(subscriptionId);
    const customerId = idOf(sub.customer) ?? '';
    const userId = sub.metadata?.supabase_user_id || userHint || (customerId ? await deps.userIdForCustomer(customerId) : null);
    if (!userId) {
      // Not ours (e.g. another product on the same Stripe account). Nothing to retry.
      await deps.finishEvent(event.id, true, 'unknown_user');
      return { status: 200, body: 'unknown_user' };
    }
    await deps.upsertSubscription(subscriptionRow(sub, userId, deps.env, deps.now?.() ?? new Date()));
    await deps.finishEvent(event.id, true);
    return { status: 200, body: 'ok' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await deps.finishEvent(event.id, false, msg.slice(0, 500));
    return { status: 500, body: 'retry' };
  }
}
