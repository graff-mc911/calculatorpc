// Owner cabinet → «Економіка»: users, subscriptions, revenue, costs, budget alerts and the settings
// (budget, thresholds, fixed costs, fees, plan limits) stored in app_config. Data: owner_economics().
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  aiCapPerClientEur,
  breakEvenClients,
  computeEconomics,
  crossedThresholds,
  fixedCostsMonthEur,
  formatBytes,
  scenario,
  type AiPrices,
  type BudgetConfig,
  type EconomicsRaw,
  type FeesConfig,
  type FixedCostsEur,
  type PlanLimits,
} from '../../core/billing/economics';
import { acknowledgeBudgetAlert, fetchOwnerEconomics, updateAppConfig, type AppConfigKey } from '../../lib/ownerApi';

const eur = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('uk-UA', { maximumFractionDigits: 1 })} %`);

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function Stat({ label, value, hint, testId }: { label: string; value: string | number; hint?: string; testId?: string }) {
  return (
    <div className="bg-white/10 border border-white/10 rounded-2xl p-4" data-testid={testId}>
      <p className="text-white/50 text-xs mb-1">{label}</p>
      <p className="text-white text-xl font-semibold">{value}</p>
      {hint && <p className="text-white/40 text-xs mt-1">{hint}</p>}
    </div>
  );
}

function Meter({ label, percent, testId }: { label: string; percent: number | null; testId: string }) {
  const p = percent ?? 0;
  const color = p >= 100 ? 'bg-red-500' : p >= 90 ? 'bg-orange-500' : p >= 75 ? 'bg-amber-400' : 'bg-emerald-500';
  return (
    <div data-testid={testId}>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-white/70">{label}</span>
        <span className="text-white font-medium">{pct(percent)}</span>
      </div>
      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${Math.min(p, 100)}%` }} />
      </div>
    </div>
  );
}

export default function EconomicsTab() {
  const [month, setMonth] = useState(currentMonth);
  const qc = useQueryClient();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['owner-economics', month],
    queryFn: () => fetchOwnerEconomics(`${month}-01`),
    retry: false,
  });
  const eco = useMemo(() => (data ? computeEconomics(data) : null), [data]);

  if (isLoading) return <p className="text-white/50 text-sm">Завантаження…</p>;
  if (error || !data || !eco) {
    return (
      <p className="text-red-400 text-sm" role="alert">
        Економіка недоступна: застосуйте міграцію 20261209110000_owner_economics.
      </p>
    );
  }

  const thresholds = data.config.budget?.alert_thresholds ?? [50, 75, 90, 100];
  const totalCrossed = crossedThresholds(eco.budget.totalPercent, thresholds);
  const openAlerts = data.alerts.filter((a) => !a.acknowledged);
  const reload = () => void qc.invalidateQueries({ queryKey: ['owner-economics'] });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-white/60 text-sm">
          Місяць{' '}
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="ml-2 bg-white/10 border border-white/10 rounded-lg px-2 py-1 text-white"
          />
        </label>
        <button type="button" onClick={() => void refetch()} className="px-3 py-1.5 rounded-lg bg-white/10 text-white/70 text-sm">
          {isFetching ? 'Оновлення…' : 'Оновити'}
        </button>
      </div>

      {(totalCrossed.length > 0 || openAlerts.length > 0) && (
        <section className="rounded-2xl border border-orange-500/40 bg-orange-500/10 p-4 space-y-2" data-testid="budget-alerts">
          {totalCrossed.length > 0 && (
            <p className="text-orange-200 text-sm">
              Загальні витрати: {pct(eco.budget.totalPercent)} місячного бюджету ({eco.totalCostsEur.toFixed(2)} з {eco.budget.totalEur} €). Пороги:{' '}
              {totalCrossed.map((t) => `${t} %`).join(', ')}.
            </p>
          )}
          {openAlerts.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-orange-100">
                AI-бюджет досяг {a.threshold} % ({Number(a.value_eur).toFixed(2)} з {Number(a.budget_eur).toFixed(2)} €)
                {a.threshold >= 100 && data.config.budget?.ai_hard_stop ? ' — AI-запити зупинено до нового місяця або збільшення бюджету' : ''}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await acknowledgeBudgetAlert(a.id);
                  reload();
                }}
                className="shrink-0 px-2 py-1 rounded-lg bg-white/10 text-white/80"
              >
                Прочитано
              </button>
            </div>
          ))}
        </section>
      )}

      <section>
        <h2 className="text-white font-semibold mb-3">Користувачі та підписки</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Користувачі" value={data.users_total} hint={`нових за місяць: ${data.users_new}`} testId="eco-users" />
          <Stat label="Активні (30 днів)" value={data.users_active_30d} />
          <Stat label="Платні підписники" value={data.subs_paying} hint={`пробний період: ${data.subs_trialing}`} testId="eco-paying" />
          <Stat label="Нові / скасовані" value={`${data.subs_new} / ${data.subs_canceled}`} hint={`скасовуються в кінці періоду: ${data.subs_canceling}`} />
        </div>
      </section>

      <section>
        <h2 className="text-white font-semibold mb-3">Гроші за місяць</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Дохід (MRR)" value={eur(eco.revenueEur)} hint={`за рік: ${eur(eco.revenueEur * 12)}`} testId="eco-revenue" />
          <Stat label="OpenAI" value={eur(eco.aiCostEur)} hint={`${data.ai_requests} запитів, прогноз ${eur(eco.forecast.aiCostEur)}`} testId="eco-ai" />
          <Stat label="Stripe комісії" value={eur(eco.stripeFeesEur)} hint="розрахунок за тарифом з налаштувань" />
          <Stat label="Фіксовані витрати" value={eur(eco.fixedCostsEur)} hint="Supabase, ChatGPT, домен, резервні копії, пошта" />
          <Stat label="Усього витрат" value={eur(eco.totalCostsEur)} hint={`прогноз на кінець місяця: ${eur(eco.forecast.totalCostsEur)}`} testId="eco-total" />
          <Stat label="Операційний прибуток" value={eur(eco.operatingProfitEur)} testId="eco-profit" />
          <Stat label="Витрати на платного клієнта" value={eur(eco.costPerPayingClientEur)} />
          <Stat label="AI на активного клієнта" value={eur(eco.aiCostPerActiveClientEur)} hint="ціль ≤ 1,50 €" testId="eco-ai-per-client" />
        </div>
        <p className="text-white/40 text-xs mt-2">
          Фактичні рахунки Supabase і трафік (egress) показує лише панель Supabase; тут — сума з налаштувань фіксованих витрат.
        </p>
      </section>

      <section className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3">
        <h2 className="text-white font-semibold">Бюджет</h2>
        <Meter label={`Загальний бюджет (${eco.budget.totalEur} €)`} percent={eco.budget.totalPercent} testId="meter-total" />
        <Meter label={`AI-бюджет (${eco.budget.aiEur} €)`} percent={eco.budget.aiPercent} testId="meter-ai" />
        <p className="text-white/50 text-xs">Прогноз загальних витрат: {pct(eco.budget.forecastTotalPercent)} бюджету.</p>
      </section>

      <section>
        <h2 className="text-white font-semibold mb-3">Навантаження, помилки, сховище</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="AI-запити за 24 год" value={data.load.ai_requests_24h} hint={`пік за хвилину: ${data.load.ai_peak_per_minute_24h}`} />
          <Stat label="Затримка AI p95" value={`${Math.round(data.load.ai_p95_latency_ms)} мс`} />
          <Stat label="Помилки" value={data.errors.ai_failed + data.errors.stripe_failed} hint={`AI: ${data.errors.ai_failed}, Stripe: ${data.errors.stripe_failed}`} testId="eco-errors" />
          <Stat label="Сховище" value={formatBytes(data.storage_bytes)} hint={`${data.storage_objects} файлів`} />
        </div>
        {Object.keys(data.ai_by_tier).length > 0 && (
          <ul className="mt-3 text-sm text-white/70 space-y-1">
            {Object.entries(data.ai_by_tier).map(([tier, v]) => (
              <li key={tier}>
                {tier}: {v.requests} запитів, {Number(v.cost_usd).toFixed(4)} $
              </li>
            ))}
          </ul>
        )}
      </section>

      <FinancialPlan config={data.config} measuredAiPerClientEur={eco.aiCostPerActiveClientEur} />

      <SettingsForm config={data.config} onSaved={reload} />
    </div>
  );
}

const FIXED_LABELS: Record<string, string> = {
  chatgpt_plus: 'ChatGPT Plus',
  sites: 'ChatGPT Sites',
  supabase: 'Supabase',
  domain_per_year: 'Домен (рік ÷ 12)',
  backups: 'Резервні копії',
  email: 'Пошта',
};

function FinancialPlan({ config, measuredAiPerClientEur }: { config: EconomicsRaw['config']; measuredAiPerClientEur: number | null }) {
  const cap = aiCapPerClientEur(config);
  const fixed = config.fixed_costs_eur ?? {};
  const be = breakEvenClients(config, cap);
  const beMeasured = measuredAiPerClientEur !== null ? breakEvenClients(config, measuredAiPerClientEur) : null;
  return (
    <section className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3" data-testid="financial-plan">
      <h2 className="text-white font-semibold">Фінансовий план</h2>
      <ul className="text-sm text-white/70 space-y-1">
        {Object.entries(fixed).map(([k, v]) => (
          <li key={k} className="flex justify-between">
            <span>{FIXED_LABELS[k] ?? k}</span>
            <span>{eur(k === 'domain_per_year' ? Number(v) / 12 : Number(v))}</span>
          </li>
        ))}
        <li className="flex justify-between text-white font-medium border-t border-white/10 pt-1">
          <span>Базові витрати на місяць</span>
          <span>{eur(fixedCostsMonthEur(fixed))}</span>
        </li>
      </ul>
      <p className="text-sm text-white/80">
        Точка беззбитковості: {be === null ? 'клієнт не покриває власних витрат — перевірте ціну' : `${be} платних клієнтів`} (AI за максимумом {eur(cap)} на клієнта)
        {beMeasured !== null && measuredAiPerClientEur !== null ? `; за фактичними витратами AI (${eur(measuredAiPerClientEur)}) — ${beMeasured}` : ''}.
      </p>
      <table className="w-full text-sm text-white/80">
        <thead>
          <tr className="text-white/50 text-xs text-left">
            <th className="font-normal">Платних клієнтів</th>
            <th className="font-normal">Дохід</th>
            <th className="font-normal">Витрати</th>
            <th className="font-normal">Прибуток</th>
          </tr>
        </thead>
        <tbody>
          {[10, 100, 1000].map((c) => {
            const s = scenario(config, c, cap);
            return (
              <tr key={c}>
                <td>{c}</td>
                <td>{eur(s.revenueEur)}</td>
                <td>{eur(s.costsEur)}</td>
                <td className={s.profitEur < 0 ? 'text-red-400' : 'text-emerald-400'}>{eur(s.profitEur)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-white/40 text-xs">
        Без перевищень тарифу Supabase (сховище, трафік) — при сотнях клієнтів їх треба додати до фіксованих витрат за фактом.
      </p>
    </section>
  );
}

type Field = { key: string; label: string };
const FIXED_FIELDS: Field[] = [
  { key: 'chatgpt_plus', label: 'ChatGPT Plus, €/міс' },
  { key: 'sites', label: 'ChatGPT Sites, €/міс' },
  { key: 'supabase', label: 'Supabase, €/міс' },
  { key: 'domain_per_year', label: 'Домен, €/рік' },
  { key: 'backups', label: 'Резервні копії, €/міс' },
  { key: 'email', label: 'Пошта, €/міс' },
];
const FEE_FIELDS: Field[] = [
  { key: 'subscription_price_eur', label: 'Ціна PRO, €/міс' },
  { key: 'stripe_percent', label: 'Stripe, %' },
  { key: 'stripe_fixed_eur', label: 'Stripe фіксовано, €' },
  { key: 'usd_per_eur', label: 'Курс, $ за 1 €' },
];
const LIMIT_FIELDS: Field[] = [
  { key: 'ai_requests_month', label: 'AI-запитів/міс' },
  { key: 'receipt_scans_month', label: 'Сканів чеків/міс' },
  { key: 'storage_gb', label: 'Сховище, ГБ' },
  { key: 'ai_budget_usd', label: 'AI-бюджет клієнта, $' },
];

function NumberInput({ label, value, onChange, name }: { label: string; value: number | undefined; onChange: (v: number) => void; name: string }) {
  return (
    <label className="block text-xs text-white/60">
      {label}
      <input
        name={name}
        type="number"
        min={0}
        step="any"
        value={value ?? ''}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full bg-white/10 border border-white/10 rounded-lg px-2 py-1.5 text-white text-sm"
      />
    </label>
  );
}

function SettingsForm({ config, onSaved }: { config: EconomicsRaw['config']; onSaved: () => void }) {
  const [budget, setBudget] = useState<BudgetConfig>(config.budget ?? {});
  const [fixed, setFixed] = useState<FixedCostsEur>(config.fixed_costs_eur ?? {});
  const [fees, setFees] = useState<FeesConfig>(config.fees ?? {});
  const [limits, setLimits] = useState<PlanLimits>(config.plan_limits ?? {});
  const [prices, setPrices] = useState<AiPrices>(config.ai_prices ?? {});
  const [thresholdsText, setThresholdsText] = useState((config.budget?.alert_thresholds ?? [50, 75, 90, 100]).join(', '));
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setBudget(config.budget ?? {});
    setFixed(config.fixed_costs_eur ?? {});
    setFees(config.fees ?? {});
    setLimits(config.plan_limits ?? {});
    setPrices(config.ai_prices ?? {});
    setThresholdsText((config.budget?.alert_thresholds ?? [50, 75, 90, 100]).join(', '));
  }, [config]);

  const save = async () => {
    const thresholds = thresholdsText
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number);
    if (thresholds.length === 0 || thresholds.some((t) => !Number.isInteger(t) || t < 1 || t > 200)) {
      setStatus({ ok: false, text: 'Пороги: цілі числа від 1 до 200 через кому' });
      return;
    }
    const all = [budget.monthly_total_eur, budget.ai_monthly_eur, ...Object.values(fixed), ...Object.values(fees)];
    if (all.some((v) => typeof v === 'number' && (!Number.isFinite(v) || v < 0))) {
      setStatus({ ok: false, text: 'Значення не можуть бути відʼємними' });
      return;
    }
    const counts = Object.values(limits).flatMap((l) => [l.ai_requests_month, l.receipt_scans_month]);
    if (counts.some((v) => v !== undefined && (!Number.isInteger(v) || v < 0))) {
      setStatus({ ok: false, text: 'Ліміти запитів і сканувань — цілі числа від 0' });
      return;
    }
    const amounts = Object.values(limits).flatMap((l) => [l.storage_gb, l.ai_budget_usd]);
    if (amounts.some((v) => v !== undefined && (!Number.isFinite(v) || v < 0))) {
      setStatus({ ok: false, text: 'Ліміти плану не можуть бути відʼємними' });
      return;
    }
    if (Object.values(prices).some((p) => !(p.input >= 0) || !(p.output >= 0))) {
      setStatus({ ok: false, text: 'Ціни моделей не можуть бути відʼємними' });
      return;
    }
    if (!(Number(fees.usd_per_eur) > 0)) {
      setStatus({ ok: false, text: 'Курс має бути більшим за 0' });
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const updates: Array<[AppConfigKey, unknown]> = [
        ['budget', { ...budget, alert_thresholds: [...new Set(thresholds)].sort((a, b) => a - b) }],
        ['fixed_costs_eur', fixed],
        ['fees', fees],
        ['plan_limits', limits],
        ...(config.ai_prices ? [['ai_prices', prices] as [AppConfigKey, unknown]] : []),
      ];
      for (const [k, v] of updates) await updateAppConfig(k, v);
      setStatus({ ok: true, text: 'Збережено' });
      onSaved();
    } catch (e) {
      setStatus({ ok: false, text: e instanceof Error ? e.message : 'Помилка збереження' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-4" data-testid="economics-settings">
      <h2 className="text-white font-semibold">Налаштування</h2>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <NumberInput name="budget.monthly_total_eur" label="Загальний бюджет, €/міс" value={budget.monthly_total_eur} onChange={(v) => setBudget({ ...budget, monthly_total_eur: v })} />
        <NumberInput name="budget.ai_monthly_eur" label="AI-бюджет, €/міс" value={budget.ai_monthly_eur} onChange={(v) => setBudget({ ...budget, ai_monthly_eur: v })} />
        <label className="block text-xs text-white/60">
          Пороги сповіщень, %
          <input
            name="budget.alert_thresholds"
            value={thresholdsText}
            onChange={(e) => setThresholdsText(e.target.value)}
            className="mt-1 w-full bg-white/10 border border-white/10 rounded-lg px-2 py-1.5 text-white text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-white/70 mt-5">
          <input
            name="budget.ai_hard_stop"
            type="checkbox"
            checked={budget.ai_hard_stop !== false}
            onChange={(e) => setBudget({ ...budget, ai_hard_stop: e.target.checked })}
          />
          Зупиняти AI при 100 %
        </label>
      </div>

      <div>
        <p className="text-white/70 text-sm mb-2">Фіксовані витрати</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {FIXED_FIELDS.map((f) => (
            <NumberInput key={f.key} name={`fixed.${f.key}`} label={f.label} value={fixed[f.key as keyof FixedCostsEur]} onChange={(v) => setFixed({ ...fixed, [f.key]: v })} />
          ))}
        </div>
      </div>

      <div>
        <p className="text-white/70 text-sm mb-2">Ціна і комісії</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {FEE_FIELDS.map((f) => (
            <NumberInput key={f.key} name={`fees.${f.key}`} label={f.label} value={fees[f.key as keyof FeesConfig]} onChange={(v) => setFees({ ...fees, [f.key]: v })} />
          ))}
        </div>
      </div>

      {Object.entries(limits).map(([plan, l]) => (
        <div key={plan}>
          <p className="text-white/70 text-sm mb-2">Ліміти плану {plan.toUpperCase()}</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {LIMIT_FIELDS.map((f) => (
              <NumberInput
                key={f.key}
                name={`limits.${plan}.${f.key}`}
                label={f.label}
                value={l[f.key as keyof typeof l]}
                onChange={(v) => setLimits({ ...limits, [plan]: { ...l, [f.key]: v } })}
              />
            ))}
          </div>
        </div>
      ))}

      {Object.keys(prices).length > 0 && (
        <div>
          <p className="text-white/70 text-sm mb-2">Ціни AI-моделей, $ за 1 млн токенів (вхід / вихід)</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {Object.entries(prices).map(([model, p]) => (
              <div key={model} className="grid grid-cols-2 gap-2">
                <NumberInput name={`prices.${model}.input`} label={`${model} вхід`} value={p.input} onChange={(v) => setPrices({ ...prices, [model]: { ...p, input: v } })} />
                <NumberInput name={`prices.${model}.output`} label={`${model} вихід`} value={p.output} onChange={(v) => setPrices({ ...prices, [model]: { ...p, output: v } })} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-medium disabled:opacity-50"
        >
          {saving ? 'Збереження…' : 'Зберегти налаштування'}
        </button>
        {status && (
          <span role="status" className={status.ok ? 'text-emerald-400 text-sm' : 'text-red-400 text-sm'}>
            {status.text}
          </span>
        )}
      </div>
    </section>
  );
}
