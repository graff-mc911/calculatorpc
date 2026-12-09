// Sites stage 5: owner cabinet → «Економіка». Synthetic aggregates from a mocked owner_economics();
// checks figures, budget alerts, acknowledging an alert, saving settings to app_config, and that a
// non-owner never reaches the page. Formulas themselves are covered by scripts/verify-economics.mts.
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const BASE = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let passed = 0;
let failed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));

const now = new Date();
const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const config = {
  fixed_costs_eur: { chatgpt_plus: 22, sites: 0, supabase: 23, domain_per_year: 30, backups: 5, email: 5 },
  budget: { monthly_total_eur: 100, ai_monthly_eur: 50, alert_thresholds: [50, 75, 90, 100], ai_hard_stop: true },
  fees: { usd_per_eur: 1, stripe_percent: 1.5, stripe_fixed_eur: 0.25, subscription_price_eur: 10 },
  plan_limits: { pro: { ai_requests_month: 200, receipt_scans_month: 50, storage_gb: 5, ai_budget_usd: 1.5 } },
  ai_prices: { 'gpt-6-luna': { input: 0.05, output: 0.25 } },
};
const economics = {
  month, users_total: 120, users_new: 30, users_active_30d: 60, subs_paying: 20, subs_trialing: 10, subs_new: 8,
  subs_canceling: 1, subs_canceled: 2, ai_cost_usd: 30, ai_requests: 3000, ai_users: 25,
  ai_by_tier: { economy: { requests: 2500, cost_usd: 5 }, vision: { requests: 500, cost_usd: 25 } },
  errors: { ai_failed: 3, stripe_failed: 1 }, load: { ai_requests_24h: 100, ai_peak_per_minute_24h: 4, ai_p95_latency_ms: 2100 },
  storage_bytes: 3 * 1024 ** 3, storage_objects: 900, config,
  alerts: [{ id: 'a50', kind: 'ai', threshold: 50, value_eur: 30, budget_eur: 50, acknowledged: false, at: now.toISOString() }],
};

async function open({ owner }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const rpcArgs = [];
  const store = await installSupabaseMock(page, {
    calls,
    stateful: true,
    tables: {
      app_owners: owner ? [{ user_id: '11111111-1111-4111-8111-111111111111' }] : [],
      app_config: Object.entries(config).map(([key, value]) => ({ key, value })),
      budget_alerts: [{ id: 'a50', acknowledged_at: null }],
    },
    rpc: {
      is_app_owner: { json: owner },
      owner_economics: (req) => {
        rpcArgs.push(JSON.parse(req.postData() || '{}'));
        return owner ? { json: economics } : { status: 403, json: { code: '42501', message: 'not authorized' } };
      },
    },
  });
  await page.goto(`${BASE}/owner`, { waitUntil: 'networkidle' });
  return { ctx, page, errors, calls, store, rpcArgs };
}

{
  const t = await open({ owner: false });
  await t.page.waitForTimeout(500);
  check(!t.page.url().endsWith('/owner'), 'non-owner is redirected away from /owner');
  check(!t.calls.includes('POST /rest/v1/rpc/owner_economics'), 'non-owner never requests economics');
  await t.ctx.close();
}

{
  const t = await open({ owner: true });
  const { page } = t;
  await page.getByRole('button', { name: 'Економіка' }).click();
  await page.getByTestId('eco-revenue').waitFor({ timeout: 10000 });
  check(t.rpcArgs[0]?.p_month === `${month}-01`, 'economics requested for the current month');
  const text = async (id) => (await page.getByTestId(id).innerText()).replace(/\s+/g, ' ');
  check((await text('eco-users')).includes('120'), 'users total shown');
  check((await text('eco-paying')).includes('20') && (await text('eco-paying')).includes('10'), 'paying and trialing subscribers shown');
  check(/200,00 €/.test(await text('eco-revenue')) && /2 400,00 €/.test(await text('eco-revenue')), 'MRR 200 € and yearly 2 400 €');
  check(/30,00 €/.test(await text('eco-ai')), 'OpenAI cost 30 €');
  // 30 AI + 57.50 fixed + 20 × 0.40 Stripe = 95.50
  check(/95,50 €/.test(await text('eco-total')), 'total costs 95.50 €');
  check(/104,50 €/.test(await text('eco-profit')), 'operating profit 104.50 €');
  check(/1,20 €/.test(await text('eco-ai-per-client')), 'AI cost per active client 1.20 € (target ≤ 1.50)');
  check((await text('eco-errors')).includes('4'), 'errors summed (AI 3 + Stripe 1)');
  check(/95,5 %/.test(await text('meter-total')) && /60 %/.test(await text('meter-ai')), 'budget meters 95.5 % total, 60 % AI');
  const plan = await text('financial-plan');
  check(plan.includes('57,50 €') && plan.includes('8 платних клієнтів'), 'financial plan: 57.50 € base, break-even 8 clients (worst-case AI)');
  check(plan.includes('752,50 €'), 'scenario 100 clients → 752.50 € profit');
  const alerts = await text('budget-alerts');
  check(alerts.includes('50 %, 75 %, 90 %') && !alerts.includes('100 %.'), 'total budget crossed 50/75/90, not 100');
  check(alerts.includes('AI-бюджет досяг 50 %'), 'unacknowledged AI alert listed');

  await page.getByRole('button', { name: 'Прочитано' }).click();
  await page.waitForTimeout(300);
  check(t.calls.includes('PATCH /rest/v1/budget_alerts') && t.store.budget_alerts[0].acknowledged_at, 'alert acknowledged in budget_alerts');

  // settings: raise AI budget, change thresholds and the PRO limit; invalid thresholds rejected first
  const settings = page.getByTestId('economics-settings');
  await settings.locator('input[name="budget.alert_thresholds"]').fill('50, abc');
  await settings.getByRole('button', { name: 'Зберегти налаштування' }).click();
  check((await settings.getByRole('status').innerText()).includes('Пороги'), 'invalid thresholds rejected with a message');
  check(!t.calls.includes('PATCH /rest/v1/app_config'), 'nothing saved on invalid input');

  await settings.locator('input[name="budget.alert_thresholds"]').fill('90, 50, 75');
  await settings.locator('input[name="limits.pro.ai_requests_month"]').fill('200.5');
  await settings.getByRole('button', { name: 'Зберегти налаштування' }).click();
  check((await settings.getByRole('status').innerText()).includes('цілі числа'), 'fractional request quota rejected');
  check(!t.calls.includes('PATCH /rest/v1/app_config'), 'nothing saved with a fractional quota');
  await settings.locator('input[name="budget.ai_monthly_eur"]').fill('80');
  await settings.locator('input[name="limits.pro.ai_requests_month"]').fill('250');
  await settings.locator('input[name="prices.gpt-6-luna.input"]').fill('0.07');
  await settings.getByRole('button', { name: 'Зберегти налаштування' }).click();
  await settings.getByRole('status').filter({ hasText: 'Збережено' }).waitFor({ timeout: 5000 });
  const cfg = Object.fromEntries(t.store.app_config.map((r) => [r.key, r.value]));
  check(cfg.budget.ai_monthly_eur === 80 && cfg.budget.alert_thresholds.join() === '50,75,90', 'budget saved with sorted thresholds');
  check(cfg.plan_limits.pro.ai_requests_month === 250 && cfg.plan_limits.pro.receipt_scans_month === 50, 'PRO limit saved, other limits kept');
  check(cfg.ai_prices['gpt-6-luna'].input === 0.07 && cfg.ai_prices['gpt-6-luna'].output === 0.25, 'AI model price saved to app_config.ai_prices');
  check(cfg.fixed_costs_eur.supabase === 23 && cfg.fees.subscription_price_eur === 10, 'untouched settings kept');
  check(t.errors.length === 0, `no page errors (${t.errors.join('; ')})`);
  await t.ctx.close();
}

await browser.close();
console.log(`owner-economics-flow: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
