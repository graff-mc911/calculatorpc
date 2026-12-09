// Owner economics: turns the owner_economics() aggregates into the panel's figures.
// Pure (no React/network) so the formulas are unit-tested in scripts/verify-economics.mts.
// Prices, fees and budgets come from app_config: nothing here is hard-coded except the formulas.

export type FixedCostsEur = { chatgpt_plus?: number; sites?: number; supabase?: number; domain_per_year?: number; backups?: number; email?: number };
export type BudgetConfig = { monthly_total_eur?: number; ai_monthly_eur?: number; alert_thresholds?: number[]; ai_hard_stop?: boolean };
export type FeesConfig = { usd_per_eur?: number; stripe_percent?: number; stripe_fixed_eur?: number; subscription_price_eur?: number };
export type AiPrices = Record<string, { input: number; output: number }>;
export type PlanLimits = Record<string, { ai_requests_month?: number; receipt_scans_month?: number; storage_gb?: number; ai_budget_usd?: number }>;

export type EconomicsRaw = {
  month: string;
  users_total: number;
  users_new: number;
  users_active_30d: number;
  subs_paying: number;
  subs_trialing: number;
  subs_new: number;
  subs_canceling: number;
  subs_canceled: number;
  ai_cost_usd: number;
  ai_requests: number;
  ai_users: number;
  ai_by_tier: Record<string, { requests: number; cost_usd: number }>;
  errors: { ai_failed: number; stripe_failed: number };
  load: { ai_requests_24h: number; ai_peak_per_minute_24h: number; ai_p95_latency_ms: number };
  storage_bytes: number;
  storage_objects: number;
  config: { fixed_costs_eur?: FixedCostsEur; budget?: BudgetConfig; fees?: FeesConfig; plan_limits?: PlanLimits; ai_prices?: AiPrices };
  alerts: Array<{ id: string; kind: string; threshold: number; value_eur: number; budget_eur: number; acknowledged: boolean; at: string }>;
};

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Share of the month elapsed at `now` (0 < f ≤ 1) for a 'YYYY-MM' month; 1 for past months. */
export function monthFraction(month: string, now: Date): number {
  const [y, m] = month.split('-').map(Number);
  const start = Date.UTC(y, m - 1, 1);
  const end = Date.UTC(y, m, 1);
  const t = now.getTime();
  if (t >= end) return 1;
  if (t <= start) return 1 / ((end - start) / 86_400_000); // first moment: count as one day
  return Math.max((t - start) / (end - start), 1 / 31);
}

export function fixedCostsMonthEur(f: FixedCostsEur = {}): number {
  return r2(n(f.chatgpt_plus) + n(f.sites) + n(f.supabase) + n(f.backups) + n(f.email) + n(f.domain_per_year) / 12);
}

export type Economics = {
  revenueEur: number; // MRR from paying subscribers
  stripeFeesEur: number;
  aiCostEur: number;
  fixedCostsEur: number;
  totalCostsEur: number;
  operatingProfitEur: number;
  costPerPayingClientEur: number | null;
  aiCostPerActiveClientEur: number | null;
  forecast: { aiCostEur: number; totalCostsEur: number };
  budget: { totalEur: number; aiEur: number; totalPercent: number | null; aiPercent: number | null; forecastTotalPercent: number | null };
  status: 'ok' | 'warning' | 'over';
};

export function computeEconomics(raw: EconomicsRaw, now = new Date()): Economics {
  const fees = raw.config.fees ?? {};
  const usdPerEur = n(fees.usd_per_eur) || 1;
  const price = n(fees.subscription_price_eur);
  const paying = n(raw.subs_paying);
  const revenueEur = r2(paying * price);
  const stripeFeesEur = r2(paying * (price * n(fees.stripe_percent) / 100 + n(fees.stripe_fixed_eur)));
  const aiCostEur = r2(n(raw.ai_cost_usd) / usdPerEur);
  const fixedCostsEur = fixedCostsMonthEur(raw.config.fixed_costs_eur);
  const totalCostsEur = r2(aiCostEur + fixedCostsEur + stripeFeesEur);
  const frac = monthFraction(raw.month, now);
  const forecastAi = r2(aiCostEur / frac);
  const forecastTotal = r2(forecastAi + fixedCostsEur + stripeFeesEur);
  const budget = raw.config.budget ?? {};
  const totalBudget = n(budget.monthly_total_eur);
  const aiBudget = n(budget.ai_monthly_eur);
  const pct = (v: number, b: number) => (b > 0 ? Math.round((v / b) * 1000) / 10 : null);
  const totalPercent = pct(totalCostsEur, totalBudget);
  const aiPercent = pct(aiCostEur, aiBudget);
  const forecastTotalPercent = pct(forecastTotal, totalBudget);
  const worst = Math.max(totalPercent ?? 0, aiPercent ?? 0);
  return {
    revenueEur,
    stripeFeesEur,
    aiCostEur,
    fixedCostsEur,
    totalCostsEur,
    operatingProfitEur: r2(revenueEur - totalCostsEur),
    costPerPayingClientEur: paying > 0 ? r2(totalCostsEur / paying) : null,
    aiCostPerActiveClientEur: n(raw.ai_users) > 0 ? r2(aiCostEur / n(raw.ai_users)) : null,
    forecast: { aiCostEur: forecastAi, totalCostsEur: forecastTotal },
    budget: { totalEur: totalBudget, aiEur: aiBudget, totalPercent, aiPercent, forecastTotalPercent },
    status: worst >= 100 ? 'over' : worst >= 75 || (forecastTotalPercent ?? 0) >= 100 ? 'warning' : 'ok',
  };
}

/** Margin one paying client leaves after Stripe and AI (€/month). */
export function marginPerClientEur(config: EconomicsRaw['config'], aiPerClientEur: number): number {
  const f = config.fees ?? {};
  const price = n(f.subscription_price_eur);
  return r2(price - (price * n(f.stripe_percent)) / 100 - n(f.stripe_fixed_eur) - aiPerClientEur);
}

/** Paying clients needed to cover the fixed costs; null when a client does not cover its own costs. */
export function breakEvenClients(config: EconomicsRaw['config'], aiPerClientEur: number): number | null {
  const m = marginPerClientEur(config, aiPerClientEur);
  if (m <= 0) return null;
  return Math.ceil(fixedCostsMonthEur(config.fixed_costs_eur) / m);
}

/** Worst-case AI cost per paying client: the server-side cap of the PRO plan, in €. */
export function aiCapPerClientEur(config: EconomicsRaw['config']): number {
  const usdPerEur = n(config.fees?.usd_per_eur) || 1;
  return r2(n(config.plan_limits?.pro?.ai_budget_usd) / usdPerEur);
}

/** Month result for `clients` paying clients (Supabase/ChatGPT plans fixed; storage/traffic overage not included). */
export function scenario(config: EconomicsRaw['config'], clients: number, aiPerClientEur: number) {
  const revenue = r2(clients * n(config.fees?.subscription_price_eur));
  const costs = r2(fixedCostsMonthEur(config.fixed_costs_eur) + clients * (n(config.fees?.subscription_price_eur) - marginPerClientEur(config, aiPerClientEur)));
  return { clients, revenueEur: revenue, costsEur: costs, profitEur: r2(revenue - costs) };
}

/** Thresholds (from config) that the current spend has crossed. Used for the total-budget alert banner. */
export function crossedThresholds(percent: number | null, thresholds: number[] = [50, 75, 90, 100]): number[] {
  if (percent === null) return [];
  return thresholds.filter((t) => percent >= t).sort((a, b) => a - b);
}

export function formatBytes(bytes: number): string {
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let v = n(bytes);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
