// Stage 16: MAISTRO PRO 10 €/month — checkout from the app trial, error states, active subscriber
// portal, return from Stripe with webhook landing a moment later. Stripe pages are stubs.
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const BASE = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let passed = 0;
let failed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const U = '11111111-1111-4111-8111-111111111111';
const days = (n) => new Date(Date.now() + n * 864e5).toISOString();

async function open(sub, functions = {}, path = '/paywall', rpc = undefined) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const bodies = {};
  const fns = {};
  for (const [name, res] of Object.entries(functions)) {
    fns[name] = async (req) => {
      bodies[name] = { body: JSON.parse(req.postData() || '{}'), auth: req.headers()['authorization'] || '' };
      return res;
    };
  }
  // stand-ins for Stripe-hosted pages
  await page.route('https://checkout.stripe.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Stripe Checkout (stub)</h1>' }));
  await page.route('https://billing.stripe.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Stripe Portal (stub)</h1>' }));
  const store = await installSupabaseMock(page, { calls, stateful: true, tables: { subscriptions: sub ? [{ user_id: U, ...sub }] : [] }, functions: fns, rpc });
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  return { ctx, page, errors, calls, bodies, store };
}

{
  const t = await open(
    { status: 'trialing', plan: null, trial_end: days(12), stripe_subscription_id: null, stripe_customer_id: null },
    { 'create-checkout-session': { json: { url: 'https://checkout.stripe.test/c/pay_123', mode: 'test' } } },
  );
  const { page } = t;
  check((await page.getByTestId('price').innerText()).replace(/\s+/g, ' ').includes('10 € / місяць'), 'price 10 €/month shown');
  check(await page.getByText(/Пробний період до .*перша оплата після його завершення/).isVisible(), 'trial user told first charge comes after trial');
  const btn = page.getByRole('button', { name: /Оформити PRO за 10/ });
  check(await btn.isEnabled(), 'trial user can subscribe (was blocked before)');
  await btn.click();
  await page.waitForURL(/checkout\.stripe\.test/, { timeout: 8000 }).catch(() => {});
  check(page.url().startsWith('https://checkout.stripe.test/c/pay_123'), 'redirected to Stripe Checkout');
  check(t.bodies['create-checkout-session']?.body?.plan === 'pro', 'checkout requested for plan pro');
  check(/^Bearer .+/.test(t.bodies['create-checkout-session']?.auth || ''), 'checkout call carries the user token');
  check(t.errors.length === 0, `no page errors (${t.errors.join('; ')})`);
  await t.ctx.close();
}
{
  const t = await open(
    { status: 'trialing', trial_end: days(-3), stripe_subscription_id: null },
    { 'create-checkout-session': { status: 503, json: { error: 'live_mode_not_approved' } } },
  );
  check(await t.page.getByText('Доступ PRO неактивний.').isVisible(), 'expired trial shown as inactive');
  await t.page.getByRole('button', { name: /Оформити PRO/ }).click();
  await t.page.getByRole('alert').waitFor({ timeout: 8000 }).catch(() => {});
  check(await t.page.getByRole('alert').filter({ hasText: 'Оплата ще не підключена' }).isVisible(), 'unconfigured/live-not-approved → clear message, no redirect');
  check(t.page.url().startsWith(BASE), 'stayed in the app');
  check(await t.page.getByRole('button', { name: /Оформити PRO/ }).isEnabled(), 'button usable again after error');
  check(t.errors.length === 0, `no page errors (${t.errors.join('; ')})`);
  await t.ctx.close();
}
{
  const t = await open(
    { status: 'active', plan: 'pro', current_period_end: days(20), stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' },
    { 'billing-portal': { json: { url: 'https://billing.stripe.test/p/sess_1' } } },
  );
  const status = await t.page.getByTestId('sub-status').innerText();
  check(/Підписка активна/.test(status) && /MAISTRO PRO · 10 €\/міс/.test(status) && /Наступна оплата/.test(status), 'active subscriber sees plan and next payment');
  check((await t.page.getByRole('button', { name: /Оформити PRO/ }).count()) === 0, 'no second checkout for paying user');
  await t.page.getByRole('button', { name: 'Керувати підпискою' }).click();
  await t.page.waitForURL(/billing\.stripe\.test/, { timeout: 8000 }).catch(() => {});
  check(t.page.url().startsWith('https://billing.stripe.test/p/sess_1'), 'manage → Stripe customer portal');
  await t.ctx.close();
}
{
  const t = await open(
    { status: 'active', plan: 'yearly', cancel_at_period_end: true, current_period_end: days(40), stripe_subscription_id: 'sub_old', stripe_customer_id: 'cus_2' },
  );
  const status = await t.page.getByTestId('sub-status').innerText();
  check(/Річний план \(попередній тариф\)/.test(status) && /Діє до/.test(status), 'legacy yearly subscriber keeps access, sees end date after cancel');
  await t.ctx.close();
}
{
  const t = await open({ status: 'trialing', trial_end: days(5), stripe_subscription_id: null, stripe_customer_id: 'cus_3' }, {}, '/paywall?billing=success');
  check(await t.page.getByText('Оплату прийнято. Підтверджуємо підписку…').isVisible(), 'back from Stripe: waiting for confirmation');
  // the webhook lands a few seconds later
  t.store.subscriptions[0] = { ...t.store.subscriptions[0], status: 'active', plan: 'pro', stripe_subscription_id: 'sub_9', current_period_end: days(30) };
  await t.page.getByText('Оплату підтверджено. Дякуємо!').waitFor({ timeout: 8000 }).catch(() => {});
  check(await t.page.getByText('Оплату підтверджено. Дякуємо!').isVisible(), 'status refreshes by itself once the webhook is processed');
  check(t.errors.length === 0, `no page errors (${t.errors.join('; ')})`);
  await t.ctx.close();
}
{
  const t = await open({ status: 'trialing', trial_end: days(-1), stripe_subscription_id: null }, {}, '/profile');
  const hero = t.page.getByRole('button', { name: /MAISTRO PRO/ });
  await hero.waitFor({ timeout: 8000 }).catch(() => {});
  check(/Не активна/.test(await hero.innerText()), 'profile shows expired trial as «Не активна» (was «Пробний період» forever)');
  await t.ctx.close();
}
{
  // Sites stage 6: the subscriber sees this month's usage against the limits set in the owner panel
  const quota = {
    plan: 'pro',
    ai_requests: { used: 200, limit: 200 },
    receipt_scans: { used: 12, limit: 50 },
    storage_bytes: { used: 1.5 * 1024 ** 3, limit: 5 * 1024 ** 3 },
  };
  const t = await open({ status: 'active', plan: 'pro', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', current_period_end: days(20) }, {}, '/paywall', { my_quota: { json: quota } });
  const usage = t.page.getByTestId('usage');
  await usage.waitFor({ timeout: 8000 }).catch(() => {});
  const txt = (await usage.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(/AI-запити 200 \/ 200/.test(txt) && txt.includes('Ліміт вичерпано'), 'usage: AI 200/200 marked as used up');
  check(/Сканування чеків 12 \/ 50/.test(txt), 'usage: receipt scans 12/50');
  check(/Сховище 1\.5 ГБ \/ 5\.0 ГБ/.test(txt), 'usage: storage 1.5 of 5 GB');
  await t.ctx.close();
  const legacy = await open({ status: 'active', plan: 'pro', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' }, {}, '/paywall', {
    my_quota: { json: { plan: 'none', ai_requests: { used: 3, limit: null }, receipt_scans: { used: 0, limit: null }, storage_bytes: { used: 0, limit: null } } },
  });
  const u2 = legacy.page.getByTestId('usage');
  await u2.waitFor({ timeout: 8000 }).catch(() => {});
  check(/AI-запити 3 \/ без ліміту/.test((await u2.innerText().catch(() => '')).replace(/\s+/g, ' ')), 'plan without a configured quota shows «без ліміту»');
  check(legacy.errors.length === 0 && t.errors.length === 0, 'no page errors on usage block');
  await legacy.ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
