-- ai_usage: owner isolation, no client writes, counters only for service_role.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test.local');

SET LOCAL ROLE service_role;
INSERT INTO public.ai_usage (owner_id, mode, model, input_tokens, output_tokens, cost_micros, status)
VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'calculator', 'gpt-5-mini', 100, 50, 125, 'ok'),
  ('aaaaaaaa-0000-4000-8000-000000000001', 'photo', 'gpt-5-mini', 900, 300, 825, 'ok'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'consult', 'gpt-5-mini', 10, 10, 23, 'ok');

DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.ai_usage_counters('aaaaaaaa-0000-4000-8000-000000000001');
  IF r.last_minute <> 2 OR r.today <> 2 OR r.month_cost_micros <> 950 THEN
    RAISE EXCEPTION 'counters wrong: % % %', r.last_minute, r.today, r.month_cost_micros;
  END IF;
  RAISE NOTICE 'OK counters for service_role';
END $$;
RESET ROLE;

-- User A sees only own rows
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM public.ai_usage) <> 2 THEN RAISE EXCEPTION 'A sees % rows', (SELECT count(*) FROM public.ai_usage); END IF;
  IF EXISTS (SELECT 1 FROM public.ai_usage WHERE owner_id <> auth.uid()) THEN RAISE EXCEPTION 'A sees foreign rows'; END IF;
  RAISE NOTICE 'OK user A isolated';
END $$;

-- User A cannot insert (even for self) and cannot call counters
DO $$
BEGIN
  BEGIN
    INSERT INTO public.ai_usage (owner_id, mode, model, status) VALUES (auth.uid(), 'x', 'y', 'ok');
    RAISE EXCEPTION 'insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK client insert denied';
  END;
  BEGIN
    PERFORM public.ai_usage_counters(auth.uid());
    RAISE EXCEPTION 'counters callable by client';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK counters denied to client';
  END;
END $$;

-- Anonymous sees nothing
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.ai_usage) <> 0 THEN RAISE EXCEPTION 'anon sees rows'; END IF;
  RAISE NOTICE 'OK anon sees nothing';
END $$;
ROLLBACK;
