-- Sites stage 5: owner panel data is owner-only. Budget alerts fire once per threshold,
-- and the global AI hard stop is enforced on the server.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email, last_sign_in_at) VALUES
  ('bbbbbbbb-0000-4000-8000-000000000001', 'owner@test.local', now()),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'client@test.local', now() - interval '40 days');
INSERT INTO public.app_owners (user_id, email) VALUES ('bbbbbbbb-0000-4000-8000-000000000001', 'owner@test.local');

-- defaults seeded from the spec
DO $$ BEGIN
  IF (SELECT (value -> 'pro' ->> 'ai_requests_month')::int FROM public.app_config WHERE key = 'plan_limits') <> 200
     OR (SELECT (value ->> 'monthly_total_eur')::int FROM public.app_config WHERE key = 'budget') <> 100 THEN
    RAISE EXCEPTION 'defaults not seeded';
  END IF;
  RAISE NOTICE 'OK limits and budget defaults live in app_config, not in code';
END $$;

-- AI spend: 30 € of a 50 € AI budget → 50 % alert only; then 52 € → 75/90/100 % and hard stop
SET LOCAL ROLE service_role;
INSERT INTO public.ai_usage (owner_id, mode, model, cost_micros, status, created_at)
  VALUES ('bbbbbbbb-0000-4000-8000-000000000002', 'calculator', 'gpt-6-luna', 30000000, 'ok', now());
DO $$ DECLARE s record; BEGIN
  SELECT * INTO s FROM public.ai_global_budget_state();
  IF s.blocked THEN RAISE EXCEPTION 'blocked below budget'; END IF;
  PERFORM public.ai_global_budget_state();  -- calling again must not duplicate alerts
  IF (SELECT count(*) FROM public.budget_alerts) <> 1 OR (SELECT threshold FROM public.budget_alerts) <> 50 THEN
    RAISE EXCEPTION 'expected exactly the 50%% alert, got %', (SELECT array_agg(threshold) FROM public.budget_alerts);
  END IF;
  RAISE NOTICE 'OK 60%% of budget → one 50%% alert, repeated checks do not duplicate it';
END $$;
INSERT INTO public.ai_usage (owner_id, mode, model, cost_micros, status, created_at)
  VALUES ('bbbbbbbb-0000-4000-8000-000000000002', 'photo', 'gpt-6.1-terra', 22000000, 'upstream_error', now());
DO $$ DECLARE s record; BEGIN
  SELECT * INTO s FROM public.ai_global_budget_state();
  IF NOT s.blocked THEN RAISE EXCEPTION 'not blocked at 104%%'; END IF;
  IF (SELECT array_agg(threshold ORDER BY threshold) FROM public.budget_alerts) <> ARRAY[50, 75, 90, 100] THEN
    RAISE EXCEPTION 'alerts wrong: %', (SELECT array_agg(threshold ORDER BY threshold) FROM public.budget_alerts);
  END IF;
  RAISE NOTICE 'OK past 100%%: 75/90/100%% alerts recorded and AI blocked server-side';
END $$;
UPDATE public.app_config SET value = value || '{"ai_hard_stop": false}' WHERE key = 'budget';
DO $$ BEGIN
  IF (SELECT blocked FROM public.ai_global_budget_state()) THEN RAISE EXCEPTION 'hard stop switch ignored'; END IF;
  RAISE NOTICE 'OK owner can switch the hard stop off (alerts only)';
END $$;

-- a client: no config, no alerts, no economics
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.app_config) <> 0 OR (SELECT count(*) FROM public.budget_alerts) <> 0 THEN
    RAISE EXCEPTION 'client sees owner data';
  END IF;
  UPDATE public.app_config SET value = '{}' WHERE key = 'budget';
  IF FOUND THEN RAISE EXCEPTION 'client changed config'; END IF;
  BEGIN
    PERFORM public.owner_economics();
    RAISE EXCEPTION 'client read economics';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.ai_global_budget_state();
    RAISE EXCEPTION 'client called budget state';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.app_config (key, value) VALUES ('evil', '{}');
    RAISE EXCEPTION 'client inserted config';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'OK clients cannot read or change config, alerts or economics';
END $$;

-- the owner: aggregates only
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000001', true);
DO $$ DECLARE e jsonb; BEGIN
  e := public.owner_economics();
  IF (e ->> 'users_total')::int < 2 THEN RAISE EXCEPTION 'users_total wrong: %', e; END IF;
  IF (e ->> 'users_active_30d')::int < 1 THEN RAISE EXCEPTION 'active users wrong'; END IF;
  IF (e ->> 'ai_cost_usd')::numeric <> 52 THEN RAISE EXCEPTION 'ai cost wrong: %', e ->> 'ai_cost_usd'; END IF;
  IF (e -> 'errors' ->> 'ai_failed')::int <> 1 THEN RAISE EXCEPTION 'errors wrong'; END IF;
  IF jsonb_array_length(e -> 'alerts') <> 4 OR NOT (e -> 'config' ? 'plan_limits') THEN RAISE EXCEPTION 'alerts/config missing'; END IF;
  IF e::text ~ '(client@test|owner@test)' THEN RAISE EXCEPTION 'economics leaks emails'; END IF;
  RAISE NOTICE 'OK owner gets aggregates (users, AI cost, errors, alerts, config) without personal data';
  UPDATE public.app_config SET value = jsonb_set(value, '{pro,ai_requests_month}', '250') WHERE key = 'plan_limits';
  IF NOT FOUND THEN RAISE EXCEPTION 'owner cannot change limits'; END IF;
  UPDATE public.budget_alerts SET acknowledged_at = now() WHERE threshold = 50;
  IF NOT FOUND THEN RAISE EXCEPTION 'owner cannot acknowledge alert'; END IF;
  RAISE NOTICE 'OK owner changes limits without code and acknowledges alerts';
END $$;
ROLLBACK;
