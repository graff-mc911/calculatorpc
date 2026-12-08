import {
  canStartCheckout, checkoutTrialEnd, handleStripeEvent, hasProAccess, planForPrice, priceForPlan,
  stripeKeyCheck, subscriptionRow, type StripeEventLike, type StripeSubscriptionLike, type SubscriptionRow, type WebhookDeps,
} from '../supabase/functions/_shared/billing/billing.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));
const ENV: Record<string, string> = { STRIPE_PRICE_PRO: 'price_pro', STRIPE_PRICE_MONTHLY: 'price_m', STRIPE_PRICE_YEARLY: 'price_y' };
const env = (k: string) => ENV[k];
const NOW = new Date('2026-12-08T12:00:00Z');
const U = '11111111-1111-4111-8111-111111111111';

// --- keys: test mode first
ok(stripeKeyCheck(() => undefined).ok === false, 'no key → not configured');
const t = stripeKeyCheck((k) => (k === 'STRIPE_SECRET_KEY' ? 'sk_test_abc' : undefined));
ok(t.ok && t.mode === 'test', 'test key accepted');
const live = stripeKeyCheck((k) => (k === 'STRIPE_SECRET_KEY' ? 'sk_live_abc' : undefined));
ok(!live.ok && live.error === 'live_mode_not_approved', 'live key refused without owner approval');
const liveOk = stripeKeyCheck((k) => ({ STRIPE_SECRET_KEY: 'sk_live_abc', STRIPE_ALLOW_LIVE: 'true' })[k]);
ok(liveOk.ok && liveOk.mode === 'live', 'live key only with STRIPE_ALLOW_LIVE=true');
ok(!stripeKeyCheck((k) => (k === 'STRIPE_SECRET_KEY' ? 'pk_test_x' : undefined)).ok, 'publishable key rejected as secret');

// --- plans / prices
ok(priceForPlan('pro', env) === 'price_pro' && planForPrice('price_pro', env) === 'pro', 'PRO price ↔ plan');
ok(planForPrice('price_y', env) === 'yearly', 'legacy yearly subscribers recognised');
ok(planForPrice('price_unknown', env, 'pro') === 'pro' && planForPrice(null, env, 'junk') === null, 'metadata fallback only for known plans');

// --- trial honoured, never doubled
const in10d = new Date(NOW.getTime() + 10 * 864e5).toISOString();
ok(checkoutTrialEnd(in10d, false, NOW) === Math.floor(new Date(in10d).getTime() / 1000), 'subscribing during app trial: first charge when trial ends');
ok(checkoutTrialEnd(new Date(NOW.getTime() + 3600e3).toISOString(), false, NOW) === undefined, 'trial ending < 48h: charge now (Stripe minimum)');
ok(checkoutTrialEnd('2026-01-01T00:00:00Z', false, NOW) === undefined, 'expired trial: charge now');
ok(checkoutTrialEnd(in10d, true, NOW) === undefined, 'resubscribe after Stripe sub: no new trial');
ok(checkoutTrialEnd(null, false, NOW) === undefined, 'no trial row: charge now');

// --- who can check out / who has access
ok(canStartCheckout(null) && canStartCheckout({ status: 'trialing', stripe_subscription_id: null }), 'app-trial users can subscribe (old paywall blocked them)');
ok(!canStartCheckout({ status: 'active', stripe_subscription_id: 'sub_1' }), 'active subscriber cannot double-subscribe');
ok(!canStartCheckout({ status: 'past_due', stripe_subscription_id: 'sub_1' }), 'past_due cannot open a 2nd subscription');
ok(canStartCheckout({ status: 'canceled', stripe_subscription_id: 'sub_1' }), 'canceled can resubscribe');
ok(hasProAccess({ status: 'active' }, NOW) && hasProAccess({ status: 'past_due' }, NOW), 'active/past_due → access (Stripe retries payment)');
ok(hasProAccess({ status: 'trialing', trial_end: in10d }, NOW), 'running trial → access');
ok(!hasProAccess({ status: 'trialing', trial_end: '2026-01-01T00:00:00Z' }, NOW), 'expired trial → no access');
ok(!hasProAccess({ status: 'trialing', trial_end: null }, NOW), 'trialing without end date → no access');
ok(!hasProAccess({ status: 'canceled' }, NOW) && !hasProAccess({ status: 'incomplete' }, NOW) && !hasProAccess(null, NOW), 'canceled/incomplete/none → no access');

// --- row mapping (both API shapes)
const sub = (o: Partial<StripeSubscriptionLike> = {}): StripeSubscriptionLike => ({
  id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: false, current_period_end: 1767225600,
  metadata: { supabase_user_id: U, plan: 'pro' }, items: { data: [{ price: { id: 'price_pro' } }] }, ...o,
});
const row = subscriptionRow(sub(), U, env, NOW);
ok(row.plan === 'pro' && row.stripe_price_id === 'price_pro' && row.current_period_end === '2026-01-01T00:00:00.000Z', 'row: plan, price, period end');
const newer = subscriptionRow(sub({ current_period_end: undefined, items: { data: [{ price: { id: 'price_pro' }, current_period_end: 1767225600 }] }, customer: { id: 'cus_1' } }), U, env, NOW);
ok(newer.current_period_end === row.current_period_end && newer.stripe_customer_id === 'cus_1', 'row: newer API (period on item, expanded customer)');

// --- webhook: idempotent, order-independent, retries on failure
function fakeDeps(state: { stripe: Record<string, StripeSubscriptionLike>; failUpsert?: number }) {
  const events = new Map<string, string>();
  const rows = new Map<string, SubscriptionRow>();
  let upserts = 0;
  const deps: WebhookDeps = {
    env,
    now: () => NOW,
    async claimEvent(id) {
      const s = events.get(id);
      if (!s || s === 'failed') { events.set(id, 'processing'); return true; }
      return false;
    },
    async finishEvent(id, okk) { events.set(id, okk ? 'processed' : 'failed'); },
    async retrieveSubscription(id) {
      const s = state.stripe[id];
      if (!s) throw new Error('no such subscription');
      return s;
    },
    async userIdForCustomer(c) { for (const r of rows.values()) if (r.stripe_customer_id === c) return r.user_id; return null; },
    async upsertSubscription(r) {
      if (state.failUpsert && state.failUpsert-- > 0) throw new Error('db down');
      upserts++;
      rows.set(r.user_id, r);
    },
  };
  return { deps, rows, events, upserts: () => upserts };
}
const ev = (id: string, type: string, object: Record<string, unknown>): StripeEventLike => ({ id, type, created: 1, data: { object } });

{
  const st = { stripe: { sub_1: sub({ status: 'active' }) } };
  const f = fakeDeps(st);
  const e1 = ev('evt_1', 'checkout.session.completed', { mode: 'subscription', subscription: 'sub_1', metadata: { supabase_user_id: U } });
  ok((await handleStripeEvent(e1, f.deps)).body === 'ok' && f.rows.get(U)?.status === 'active', 'checkout completed → PRO active');
  ok((await handleStripeEvent(e1, f.deps)).body === 'duplicate' && f.upserts() === 1, 'same event delivered twice → processed once');

  // out of order: an old "trialing/created" arrives after "active" — we re-read Stripe, so state stays active
  const late = ev('evt_0', 'customer.subscription.created', { id: 'sub_1', status: 'incomplete', customer: 'cus_1' });
  await handleStripeEvent(late, f.deps);
  ok(f.rows.get(U)?.status === 'active', 'late/out-of-order event cannot downgrade (state re-read from Stripe)');

  st.stripe.sub_1 = sub({ status: 'past_due' });
  await handleStripeEvent(ev('evt_2', 'invoice.payment_failed', { subscription: 'sub_1' }), f.deps);
  ok(f.rows.get(U)?.status === 'past_due', 'payment failed → past_due');
  st.stripe.sub_1 = sub({ status: 'active' });
  await handleStripeEvent(ev('evt_3', 'invoice.paid', { parent: { subscription_details: { subscription: 'sub_1' } } }), f.deps);
  ok(f.rows.get(U)?.status === 'active', 'invoice paid (new API shape) → active again');
  st.stripe.sub_1 = sub({ status: 'active', cancel_at_period_end: true });
  await handleStripeEvent(ev('evt_4', 'customer.subscription.updated', { id: 'sub_1' }), f.deps);
  ok(f.rows.get(U)?.cancel_at_period_end === true && hasProAccess(f.rows.get(U)!, NOW), 'cancel at period end → keeps access until then');
  st.stripe.sub_1 = sub({ status: 'canceled', metadata: {} });
  await handleStripeEvent(ev('evt_5', 'customer.subscription.deleted', { id: 'sub_1' }), f.deps);
  ok(f.rows.get(U)?.status === 'canceled' && !hasProAccess(f.rows.get(U)!, NOW), 'subscription deleted → access ends (user found via customer id)');
}
{
  const st = { stripe: { sub_1: sub() }, failUpsert: 1 };
  const f = fakeDeps(st);
  const e = ev('evt_9', 'customer.subscription.updated', { id: 'sub_1' });
  const r1 = await handleStripeEvent(e, f.deps);
  ok(r1.status === 500 && f.events.get('evt_9') === 'failed', 'DB failure → 500 so Stripe retries');
  const r2 = await handleStripeEvent(e, f.deps);
  ok(r2.status === 200 && f.rows.get(U)?.status === 'active', 'Stripe retry succeeds and is applied');
}
{
  const f = fakeDeps({ stripe: { sub_x: sub({ id: 'sub_x', customer: 'cus_other', metadata: {} }) } });
  const r = await handleStripeEvent(ev('evt_10', 'customer.subscription.updated', { id: 'sub_x' }), f.deps);
  ok(r.status === 200 && r.body === 'unknown_user' && f.rows.size === 0, 'foreign subscription on same Stripe account ignored (no retry storm)');
  ok((await handleStripeEvent(ev('evt_11', 'charge.refunded', {}), f.deps)).body === 'ignored', 'unrelated event types ignored');
  ok((await handleStripeEvent(ev('evt_12', 'checkout.session.completed', { mode: 'payment' }), f.deps)).body === 'ignored', 'one-off payment checkout ignored');
}

console.log(`verify-billing: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
