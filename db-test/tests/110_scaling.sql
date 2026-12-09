-- Sites stage 7 (scaling): every foreign key has an index that starts with its columns (joins, cascades,
-- RLS lookups stay index scans at 1M users), and RLS policies call auth.uid() once per query
-- ((SELECT auth.uid()) is an initPlan) instead of once per row.
\set ON_ERROR_STOP 1
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(format('%s(%s)', c.conrelid::regclass, (SELECT string_agg(a.attname, ',') FROM pg_attribute a
                    WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey))), ' ')
    INTO bad
    FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
   WHERE c.contype = 'f' AND n.nspname = 'public'
     AND NOT EXISTS (
       SELECT 1 FROM pg_index i
        WHERE i.indrelid = c.conrelid
          AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
          AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'foreign keys without an index: %', bad; END IF;
  RAISE NOTICE 'OK every foreign key is backed by an index';

  SELECT string_agg(tablename || '.' || policyname, ' ') INTO bad FROM pg_policies
   WHERE schemaname = 'public'
     AND (coalesce(qual, '') || coalesce(with_check, '')) ~ 'auth\.uid\(\)'
     AND (coalesce(qual, '') || coalesce(with_check, '')) ~ '(?<!SELECT )auth\.uid\(\)';
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'policies calling auth.uid() per row: %', bad; END IF;
  RAISE NOTICE 'OK RLS policies evaluate auth.uid() once per query';
END $$;

-- AI capacity slots: per-user and global caps, expiry of leaked slots, server-only
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('dddddddd-0000-4000-8000-000000000001', 'a@test.local'),
  ('dddddddd-0000-4000-8000-000000000002', 'b@test.local');
UPDATE public.app_config SET value = '{"max_concurrent": 3, "max_concurrent_per_user": 2}' WHERE key = 'ai_capacity';
SET LOCAL ROLE service_role;
DO $$ DECLARE s1 uuid; s2 uuid; s3 uuid; s4 uuid; BEGIN
  s1 := public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000001');
  s2 := public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000001');
  s3 := public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000001');
  IF s1 IS NULL OR s2 IS NULL OR s3 IS NOT NULL THEN RAISE EXCEPTION 'per-user cap wrong'; END IF;
  s3 := public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000002');
  s4 := public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000002');
  IF s3 IS NULL OR s4 IS NOT NULL THEN RAISE EXCEPTION 'global cap wrong'; END IF;
  RAISE NOTICE 'OK 2 slots per user, 3 for the whole service, then refused';
  PERFORM public.ai_release_slot(s1);
  IF public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000002') IS NULL THEN RAISE EXCEPTION 'released slot not reusable'; END IF;
  UPDATE public.ai_inflight SET started_at = now() - interval '2 minutes';
  IF public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000001') IS NULL THEN RAISE EXCEPTION 'leaked slots never expire'; END IF;
  RAISE NOTICE 'OK released slots are reused; slots of crashed requests expire after 90 s';
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'dddddddd-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  BEGIN
    PERFORM public.ai_acquire_slot('dddddddd-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'client took a slot directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'OK only the server manages AI slots';
END $$;
ROLLBACK;
