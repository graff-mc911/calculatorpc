-- Sites stage 5: owner economics panel, budgets and server-side spend limits.
-- Additive only. Everything here is readable and writable by app owners only (is_app_owner()).
--
-- app_config    key → jsonb settings: fixed costs, budget, alert thresholds and plan limits.
--               Prices and limits are kept here, not in code.
-- budget_alerts one row per (month, kind, threshold) when spend crosses 50/75/90/100 %.
-- owner_economics(month)     aggregates for the panel. No private documents, no per-user content.
-- ai_global_budget_state()   used by ai-router (service role) for the global AI stop.

CREATE TABLE IF NOT EXISTS public.app_config (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,62}$'),
  value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_config_owner_read ON public.app_config;
CREATE POLICY app_config_owner_read ON public.app_config FOR SELECT TO authenticated USING (public.is_app_owner());
DROP POLICY IF EXISTS app_config_owner_write ON public.app_config;
CREATE POLICY app_config_owner_write ON public.app_config FOR UPDATE TO authenticated
  USING (public.is_app_owner()) WITH CHECK (public.is_app_owner());
REVOKE ALL ON public.app_config FROM anon;
GRANT SELECT, UPDATE ON public.app_config TO authenticated;
GRANT ALL ON public.app_config TO service_role;

DROP TRIGGER IF EXISTS app_config_touch ON public.app_config;
CREATE TRIGGER app_config_touch BEFORE UPDATE ON public.app_config
  FOR EACH ROW EXECUTE FUNCTION public.maistro_touch_updated_at();

-- Defaults from the owner's spec (2026-12-09). Existing values are never overwritten.
INSERT INTO public.app_config (key, value) VALUES
  ('fixed_costs_eur', '{"chatgpt_plus": 22, "sites": 0, "supabase": 23, "domain_per_year": 30, "backups": 5, "email": 5}'),
  ('budget', '{"monthly_total_eur": 100, "ai_monthly_eur": 50, "alert_thresholds": [50, 75, 90, 100], "ai_hard_stop": true}'),
  ('fees', '{"usd_per_eur": 1.0, "stripe_percent": 1.5, "stripe_fixed_eur": 0.25, "subscription_price_eur": 10}'),
  ('plan_limits', '{"pro": {"ai_requests_month": 200, "receipt_scans_month": 50, "storage_gb": 5, "ai_budget_usd": 1.5}, "trial": {"ai_requests_month": 30, "receipt_scans_month": 10, "storage_gb": 1, "ai_budget_usd": 0.3}}')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.budget_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  kind text NOT NULL CHECK (kind IN ('ai', 'total')),
  threshold integer NOT NULL CHECK (threshold BETWEEN 1 AND 1000),
  value_eur numeric(12, 2) NOT NULL,
  budget_eur numeric(12, 2) NOT NULL,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period, kind, threshold)
);
ALTER TABLE public.budget_alerts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS budget_alerts_owner_read ON public.budget_alerts;
CREATE POLICY budget_alerts_owner_read ON public.budget_alerts FOR SELECT TO authenticated USING (public.is_app_owner());
DROP POLICY IF EXISTS budget_alerts_owner_ack ON public.budget_alerts;
CREATE POLICY budget_alerts_owner_ack ON public.budget_alerts FOR UPDATE TO authenticated
  USING (public.is_app_owner()) WITH CHECK (public.is_app_owner());
REVOKE ALL ON public.budget_alerts FROM anon;
GRANT SELECT, UPDATE (acknowledged_at) ON public.budget_alerts TO authenticated;
GRANT ALL ON public.budget_alerts TO service_role;
DROP TRIGGER IF EXISTS budget_alerts_touch ON public.budget_alerts;
CREATE TRIGGER budget_alerts_touch BEFORE UPDATE ON public.budget_alerts
  FOR EACH ROW EXECUTE FUNCTION public.maistro_touch_updated_at();

-- Global AI spend this month vs the AI budget. Called by ai-router / recognize-receipt (service role)
-- before every model call. It also records threshold alerts: the first call past each threshold
-- inserts a row, and later calls are no-ops thanks to the unique key.
CREATE OR REPLACE FUNCTION public.ai_global_budget_state()
RETURNS TABLE (spent_usd numeric, budget_usd numeric, blocked boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  b jsonb := coalesce((SELECT value FROM public.app_config WHERE key = 'budget'), '{}'::jsonb);
  f jsonb := coalesce((SELECT value FROM public.app_config WHERE key = 'fees'), '{}'::jsonb);
  rate numeric := coalesce((f ->> 'usd_per_eur')::numeric, 1.0);
  budget_eur numeric := coalesce((b ->> 'ai_monthly_eur')::numeric, 0);
  spent numeric;
  t integer;
BEGIN
  SELECT coalesce(sum(cost_micros), 0) / 1e6 INTO spent
    FROM public.ai_usage WHERE created_at >= date_trunc('month', now());
  IF budget_eur > 0 THEN
    FOR t IN SELECT jsonb_array_elements_text(coalesce(b -> 'alert_thresholds', '[50,75,90,100]'::jsonb))::integer LOOP
      IF spent / rate >= budget_eur * t / 100.0 THEN
        INSERT INTO public.budget_alerts (period, kind, threshold, value_eur, budget_eur)
        VALUES (to_char(now(), 'YYYY-MM'), 'ai', t, round(spent / rate, 2), budget_eur)
        ON CONFLICT (period, kind, threshold) DO NOTHING;
      END IF;
    END LOOP;
  END IF;
  RETURN QUERY SELECT spent, budget_eur * rate,
    (budget_eur > 0 AND coalesce((b ->> 'ai_hard_stop')::boolean, true) AND spent >= budget_eur * rate);
END;
$$;
REVOKE ALL ON FUNCTION public.ai_global_budget_state() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_global_budget_state() TO service_role;

-- Panel aggregates for one month. Counts and sums only.
CREATE OR REPLACE FUNCTION public.owner_economics(p_month date DEFAULT now()::date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m_start timestamptz := date_trunc('month', p_month::timestamptz);
  m_end timestamptz := date_trunc('month', p_month::timestamptz) + interval '1 month';
  result jsonb;
BEGIN
  IF NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'month', to_char(m_start, 'YYYY-MM'),
    'users_total', (SELECT count(*) FROM auth.users),
    'users_new', (SELECT count(*) FROM auth.users WHERE created_at >= m_start AND created_at < m_end),
    'users_active_30d', (SELECT count(*) FROM auth.users WHERE last_sign_in_at > now() - interval '30 days'),
    'subs_paying', (SELECT count(*) FROM public.subscriptions WHERE status IN ('active', 'past_due')),
    'subs_trialing', (SELECT count(*) FROM public.subscriptions WHERE status = 'trialing' AND (trial_end IS NULL OR trial_end > now())),
    'subs_new', (SELECT count(*) FROM public.subscriptions WHERE status IN ('active', 'past_due', 'canceled') AND created_at >= m_start AND created_at < m_end AND stripe_subscription_id IS NOT NULL),
    'subs_canceling', (SELECT count(*) FROM public.subscriptions WHERE cancel_at_period_end AND status IN ('active', 'trialing', 'past_due')),
    'subs_canceled', (SELECT count(*) FROM public.subscriptions WHERE status = 'canceled' AND updated_at >= m_start AND updated_at < m_end),
    'ai_cost_usd', (SELECT coalesce(sum(cost_micros), 0) / 1e6 FROM public.ai_usage WHERE created_at >= m_start AND created_at < m_end),
    'ai_requests', (SELECT count(*) FROM public.ai_usage WHERE created_at >= m_start AND created_at < m_end),
    'ai_users', (SELECT count(DISTINCT owner_id) FROM public.ai_usage WHERE created_at >= m_start AND created_at < m_end),
    'ai_by_tier', (SELECT coalesce(jsonb_object_agg(t, jsonb_build_object('requests', n, 'cost_usd', c)), '{}'::jsonb) FROM (
        SELECT coalesce(tier, 'legacy') AS t, count(*) AS n, sum(cost_micros) / 1e6 AS c
        FROM public.ai_usage WHERE created_at >= m_start AND created_at < m_end GROUP BY 1) x),
    'errors', jsonb_build_object(
      'ai_failed', (SELECT count(*) FROM public.ai_usage WHERE status <> 'ok' AND created_at >= m_start AND created_at < m_end),
      'stripe_failed', (SELECT count(*) FROM public.stripe_events WHERE status = 'failed' AND updated_at >= m_start AND updated_at < m_end)),
    'load', jsonb_build_object(
      'ai_requests_24h', (SELECT count(*) FROM public.ai_usage WHERE created_at > now() - interval '24 hours'),
      'ai_peak_per_minute_24h', (SELECT coalesce(max(n), 0) FROM (SELECT count(*) AS n FROM public.ai_usage
                                  WHERE created_at > now() - interval '24 hours' GROUP BY date_trunc('minute', created_at)) x),
      'ai_p95_latency_ms', (SELECT coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY latency_ms), 0) FROM public.ai_usage
                            WHERE created_at > now() - interval '24 hours')),
    'storage_bytes', (SELECT coalesce(sum((metadata ->> 'size')::bigint), 0) FROM storage.objects),
    'storage_objects', (SELECT count(*) FROM storage.objects),
    'config', (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM public.app_config),
    'alerts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'threshold', threshold, 'value_eur', value_eur,
                 'budget_eur', budget_eur, 'acknowledged', acknowledged_at IS NOT NULL, 'at', created_at) ORDER BY created_at DESC), '[]'::jsonb)
               FROM public.budget_alerts WHERE period = to_char(m_start, 'YYYY-MM'))
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.owner_economics(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_economics(date) TO authenticated;

CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON public.ai_usage (created_at);
