// Owner economics formulas (src/core/billing/economics.ts).
import { aiCapPerClientEur, breakEvenClients, computeEconomics, crossedThresholds, fixedCostsMonthEur, formatBytes, marginPerClientEur, monthFraction, scenario, type EconomicsRaw } from '../src/core/billing/economics.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));
const near = (a: number | null, b: number, eps = 0.011) => a !== null && Math.abs(a - b) <= eps;

const config = {
  fixed_costs_eur: { chatgpt_plus: 22, sites: 0, supabase: 23, domain_per_year: 30, backups: 5, email: 5 },
  budget: { monthly_total_eur: 100, ai_monthly_eur: 50, alert_thresholds: [50, 75, 90, 100], ai_hard_stop: true },
  fees: { usd_per_eur: 1.0, stripe_percent: 1.5, stripe_fixed_eur: 0.25, subscription_price_eur: 10 },
};
const raw = (over: Partial<EconomicsRaw> = {}): EconomicsRaw => ({
  month: '2026-12', users_total: 120, users_new: 30, users_active_30d: 60, subs_paying: 20, subs_trialing: 10, subs_new: 8,
  subs_canceling: 1, subs_canceled: 2, ai_cost_usd: 15, ai_requests: 3000, ai_users: 25, ai_by_tier: {},
  errors: { ai_failed: 3, stripe_failed: 0 }, load: { ai_requests_24h: 100, ai_peak_per_minute_24h: 4, ai_p95_latency_ms: 2100 },
  storage_bytes: 3 * 1024 ** 3, storage_objects: 900, config, alerts: [], ...over,
});

ok(fixedCostsMonthEur(config.fixed_costs_eur) === 57.5, 'fixed costs = 57.50 €/month (spec: ChatGPT 22 + Supabase 23 + domain 30/12 + backups 5 + email 5)');

const mid = new Date(Date.UTC(2026, 11, 16, 12)); // middle of December
ok(near(monthFraction('2026-12', mid), 15.5 / 31, 0.001), 'month fraction mid-December');
ok(monthFraction('2026-11', mid) === 1, 'past month counts as complete');

const e = computeEconomics(raw(), mid);
ok(e.revenueEur === 200, 'revenue = 20 paying × 10 €');
ok(near(e.stripeFeesEur, 20 * (0.15 + 0.25)), 'Stripe fees = 0.40 € per 10 € subscription (spec ≈ 0.47 incl. VAT-free EEA cards)');
ok(e.aiCostEur === 15, 'AI cost in € via configured rate');
ok(near(e.totalCostsEur, 15 + 57.5 + 8), 'total = AI + fixed + Stripe');
ok(near(e.operatingProfitEur, 200 - 80.5), 'operating profit');
ok(near(e.costPerPayingClientEur, 80.5 / 20), 'cost per paying client');
ok(near(e.aiCostPerActiveClientEur, 15 / 25), 'AI cost per active AI client');
ok(near(e.forecast.aiCostEur, 15 / (15.5 / 31), 0.05), 'AI forecast extrapolates to month end (~30 €)');
ok(near(e.budget.totalPercent, 80.5) && near(e.budget.aiPercent, 30), 'budget usage in %');
ok(e.status === 'warning', 'over 75 % of total budget → warning');
ok(computeEconomics(raw({ ai_cost_usd: 60 }), mid).status === 'over', 'AI over its budget → over');
ok(computeEconomics(raw({ ai_cost_usd: 1, subs_paying: 0 }), mid).costPerPayingClientEur === null, 'no paying clients → no per-client figure (no division by zero)');
ok(computeEconomics(raw({ ai_cost_usd: 1, subs_paying: 0 }), mid).status === 'ok', 'small spend → ok');
ok(near(computeEconomics(raw({ ai_cost_usd: 10.8, config: { ...config, fees: { ...config.fees, usd_per_eur: 1.08 } } }), mid).aiCostEur, 10), 'USD → EUR conversion from config');
ok(computeEconomics(raw({ config: { ...config, budget: {} } }), mid).budget.totalPercent === null, 'no budget set → no percentage');

ok(crossedThresholds(80.5).join() === '50,75', 'crossed thresholds 50/75 at 80.5 %');
ok(crossedThresholds(100, [90, 50, 100]).join() === '50,90,100', 'custom thresholds sorted');
ok(crossedThresholds(null).length === 0, 'no budget → no alerts');
ok(formatBytes(3 * 1024 ** 3) === '3.0 ГБ' && formatBytes(512) === '512 Б', 'storage formatting');

// stage 9: financial plan from config (57.50 € fixed, 10 € price, AI capped at $1.50)
const cfg = { ...config, plan_limits: { pro: { ai_budget_usd: 1.5 } } };
ok(aiCapPerClientEur(cfg) === 1.5, 'worst-case AI per client = server cap 1.50 €');
ok(marginPerClientEur(cfg, 1.5) === 8.1, 'margin per client: 10 − 0.40 Stripe − 1.50 AI = 8.10 €');
ok(breakEvenClients(cfg, 1.5) === 8, 'break-even: 57.50 / 8.10 → 8 paying clients cover the base budget');
ok(breakEvenClients(cfg, 0.77) === 7, 'at the modelled 0.77 € AI → 7 clients');
ok(breakEvenClients({ ...cfg, fees: { ...cfg.fees, subscription_price_eur: 1 } }, 1.5) === null, 'price below per-client cost → no break-even (null, not a negative number)');
const s100 = scenario(cfg, 100, 1.5);
ok(s100.revenueEur === 1000 && near(s100.costsEur, 57.5 + 190) && near(s100.profitEur, 752.5), '100 clients: 1 000 € revenue, 247.50 € costs, 752.50 € profit (worst-case AI)');
ok(scenario(cfg, 0, 1.5).profitEur === -57.5, '0 clients: the base budget is the loss');

console.log(`verify-economics: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
