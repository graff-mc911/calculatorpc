-- Sites stage 6: PRO quotas come from app_config.plan_limits, packs add to them, storage cap via RLS,
-- users without a plan entry keep working without quotas.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'pro@test.local'),
  ('cccccccc-0000-4000-8000-000000000002', 'legacy@test.local'),
  ('cccccccc-0000-4000-8000-000000000003', 'trial-over@test.local');
-- signup trigger already gave each user a trial row
UPDATE public.subscriptions SET status = 'active', trial_end = NULL WHERE user_id = 'cccccccc-0000-4000-8000-000000000001';
UPDATE public.subscriptions SET status = 'canceled' WHERE user_id = 'cccccccc-0000-4000-8000-000000000002';
UPDATE public.subscriptions SET status = 'trialing', trial_end = now() - interval '1 day' WHERE user_id = 'cccccccc-0000-4000-8000-000000000003';

SET LOCAL ROLE service_role;
-- 3 AI answers (one failed upstream → not counted), 2 receipt scans
INSERT INTO public.ai_usage (owner_id, mode, model, cost_micros, status) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'calculator', 'gpt-6-luna', 1000, 'ok'),
  ('cccccccc-0000-4000-8000-000000000001', 'estimate', 'gpt-6.2-sol', 9000, 'invalid_output'),
  ('cccccccc-0000-4000-8000-000000000001', 'photo', 'gpt-6.1-terra', 0, 'upstream_error'),
  ('cccccccc-0000-4000-8000-000000000001', 'receipt', 'gpt-6.1-terra', 3000, 'ok'),
  ('cccccccc-0000-4000-8000-000000000001', 'receipt', 'gpt-6.1-terra', 3000, 'ok');
DO $$ DECLARE q jsonb := public.plan_quota_state('cccccccc-0000-4000-8000-000000000001'); BEGIN
  IF q ->> 'plan' <> 'pro'
     OR (q -> 'ai_requests' ->> 'used')::int <> 2 OR (q -> 'ai_requests' ->> 'limit')::int <> 200
     OR (q -> 'receipt_scans' ->> 'used')::int <> 2 OR (q -> 'receipt_scans' ->> 'limit')::int <> 50
     OR (q -> 'storage_bytes' ->> 'limit')::bigint <> 5::bigint * 1073741824
     OR (q -> 'ai_budget_micros' ->> 'limit')::bigint <> 1500000 OR (q -> 'ai_budget_micros' ->> 'used')::bigint <> 16000 THEN
    RAISE EXCEPTION 'pro quota wrong: %', q;
  END IF;
  RAISE NOTICE 'OK PRO: 200 AI / 50 scans / 5 GB / $1.50 from app_config; failed calls not counted, scans counted apart';
END $$;

UPDATE public.app_config SET value = jsonb_set(value, '{pro,ai_requests_month}', '250') WHERE key = 'plan_limits';
INSERT INTO public.usage_packs (user_id, kind, amount, source, valid_from, valid_until) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'ai_requests', 100, 'owner_grant', now(), now() + interval '30 days'),
  ('cccccccc-0000-4000-8000-000000000001', 'receipt_scans', 25, 'owner_grant', now() - interval '40 days', now() - interval '10 days'),
  ('cccccccc-0000-4000-8000-000000000001', 'storage_gb', 10, 'stripe', now(), NULL);
DO $$ DECLARE q jsonb := public.plan_quota_state('cccccccc-0000-4000-8000-000000000001'); BEGIN
  IF (q -> 'ai_requests' ->> 'limit')::int <> 350 OR (q -> 'receipt_scans' ->> 'limit')::int <> 50
     OR (q -> 'storage_bytes' ->> 'limit')::bigint <> 15::bigint * 1073741824 THEN
    RAISE EXCEPTION 'limit change or packs not applied: %', q;
  END IF;
  RAISE NOTICE 'OK owner edit (250) + AI pack (100) = 350; expired pack ignored; storage pack adds 10 GB';
END $$;

DO $$ DECLARE q jsonb := public.plan_quota_state('cccccccc-0000-4000-8000-000000000002'); BEGIN
  IF q ->> 'plan' <> 'none' OR q -> 'ai_requests' ->> 'limit' IS NOT NULL OR q -> 'storage_bytes' ->> 'limit' IS NOT NULL THEN
    RAISE EXCEPTION 'canceled user got quotas: %', q;
  END IF;
  IF public.plan_quota_state('cccccccc-0000-4000-8000-000000000003') ->> 'plan' <> 'none' THEN
    RAISE EXCEPTION 'ended trial still counted as trial';
  END IF;
  RAISE NOTICE 'OK canceled subscription / ended trial → plan none, no quota unless the owner adds one';
END $$;

-- storage cap: PRO user at 15 GB used cannot upload more; another user can
INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES
  ('project-files', 'cccccccc-0000-4000-8000-000000000001/p/big.bin', 'cccccccc-0000-4000-8000-000000000001',
   jsonb_build_object('size', 15::bigint * 1073741824));
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'cccccccc-0000-4000-8000-000000000001', true);
DO $$ DECLARE q jsonb := public.my_quota(); BEGIN
  IF (q -> 'storage_bytes' ->> 'used')::bigint <> 15::bigint * 1073741824 THEN RAISE EXCEPTION 'my_quota wrong: %', q; END IF;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner_id, metadata)
      VALUES ('project-files', 'cccccccc-0000-4000-8000-000000000001/p/more.jpg', 'cccccccc-0000-4000-8000-000000000001', '{"size": 10}');
    RAISE EXCEPTION 'upload over the storage limit was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.usage_packs (user_id, kind, amount, source)
      VALUES ('cccccccc-0000-4000-8000-000000000001', 'storage_gb', 100, 'owner_grant');
    RAISE EXCEPTION 'client granted itself a pack';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.plan_quota_state('cccccccc-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'client read another user''s quota';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF (SELECT count(*) FROM public.usage_packs) <> 3 THEN RAISE EXCEPTION 'client does not see own packs'; END IF;
  RAISE NOTICE 'OK at the storage limit uploads are refused; packs and other users'' quotas are server-only';
END $$;
SELECT set_config('request.jwt.claim.sub', 'cccccccc-0000-4000-8000-000000000002', true);
DO $$ BEGIN
  INSERT INTO storage.objects (bucket_id, name, owner_id, metadata)
    VALUES ('project-files', 'cccccccc-0000-4000-8000-000000000002/p/a.jpg', 'cccccccc-0000-4000-8000-000000000002', '{"size": 10}');
  IF (SELECT count(*) FROM public.usage_packs) <> 0 THEN RAISE EXCEPTION 'user sees someone else''s packs'; END IF;
  RAISE NOTICE 'OK a user without a storage quota uploads as before';
END $$;
ROLLBACK;

-- bad owner input (fraction, text, negative) never breaks quotas for everyone on the plan
BEGIN;
INSERT INTO auth.users (id, email) VALUES ('cccccccc-0000-4000-8000-000000000009', 'pro2@test.local');
UPDATE public.subscriptions SET status = 'active' WHERE user_id = 'cccccccc-0000-4000-8000-000000000009';
UPDATE public.app_config SET value = jsonb_set(jsonb_set(jsonb_set(value, '{pro,ai_requests_month}', '200.5'),
  '{pro,receipt_scans_month}', '"lots"'), '{pro,storage_gb}', '-1') WHERE key = 'plan_limits';
SET LOCAL ROLE service_role;
DO $$ DECLARE q jsonb := public.plan_quota_state('cccccccc-0000-4000-8000-000000000009'); BEGIN
  IF (q -> 'ai_requests' ->> 'limit')::int <> 200 OR q -> 'receipt_scans' ->> 'limit' IS NOT NULL OR q -> 'storage_bytes' ->> 'limit' IS NOT NULL THEN
    RAISE EXCEPTION 'tolerant limits wrong: %', q;
  END IF;
  RAISE NOTICE 'OK 200.5 → 200, text or negative limit → no limit; no error for the whole plan';
END $$;
ROLLBACK;
