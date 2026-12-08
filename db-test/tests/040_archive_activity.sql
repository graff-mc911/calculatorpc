-- Trash + activity history: written by triggers only, private per user, cleaned with the account.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test.local');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
INSERT INTO public.clients (id, user_id, name) VALUES ('cccc0000-0000-4000-8000-00000000000c', auth.uid(), 'Клієнт A');
INSERT INTO public.projects (id, user_id, name) VALUES ('aaaa0000-0000-4000-8000-00000000000a', auth.uid(), 'Об''єкт A');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.activity_log WHERE action = 'created';
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 created rows, got %', n; END IF;
  RAISE NOTICE 'OK inserts logged';

  UPDATE public.clients SET deleted_at = now() WHERE id = 'cccc0000-0000-4000-8000-00000000000c';
  UPDATE public.clients SET deleted_at = NULL WHERE id = 'cccc0000-0000-4000-8000-00000000000c';
  IF NOT EXISTS (SELECT 1 FROM public.activity_log WHERE action = 'trashed' AND label = 'Клієнт A')
     OR NOT EXISTS (SELECT 1 FROM public.activity_log WHERE action = 'restored' AND entity = 'clients') THEN
    RAISE EXCEPTION 'trash/restore not logged';
  END IF;
  RAISE NOTICE 'OK client trash and restore logged';

  SELECT count(*) INTO n FROM public.activity_log;
  UPDATE public.projects SET updated_at = now() + interval '1 minute' WHERE id = 'aaaa0000-0000-4000-8000-00000000000a';
  IF (SELECT count(*) FROM public.activity_log) <> n THEN RAISE EXCEPTION 'timestamp-only update logged'; END IF;
  RAISE NOTICE 'OK timestamp-only update not logged';

  DELETE FROM public.projects WHERE id = 'aaaa0000-0000-4000-8000-00000000000a';
  IF NOT EXISTS (SELECT 1 FROM public.activity_log WHERE action = 'deleted' AND entity = 'projects') THEN
    RAISE EXCEPTION 'delete not logged';
  END IF;
  RAISE NOTICE 'OK permanent delete logged';

  BEGIN
    INSERT INTO public.activity_log (owner_id, entity, action) VALUES (auth.uid(), 'x', 'created');
    RAISE EXCEPTION 'client wrote to activity_log';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK activity log cannot be written by client'; END;
  BEGIN
    DELETE FROM public.activity_log;
    IF (SELECT count(*) FROM public.activity_log) = 0 THEN RAISE EXCEPTION 'client erased activity_log'; END IF;
    RAISE NOTICE 'OK activity log cannot be erased by client';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK activity log cannot be erased by client'; END;
END $$;

SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.activity_log) <> 0 THEN RAISE EXCEPTION 'B sees A history'; END IF;
  IF (SELECT count(*) FROM public.clients) <> 0 THEN RAISE EXCEPTION 'B sees A clients'; END IF;
  UPDATE public.clients SET deleted_at = now();
  RAISE NOTICE 'OK user B sees no history or clients of A';
END $$;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  IF (SELECT deleted_at FROM public.clients) IS NOT NULL THEN RAISE EXCEPTION 'B trashed A client'; END IF;
  RAISE NOTICE 'OK B could not trash A client';
END $$;

-- account deletion removes the user's rows and history without trigger errors
RESET ROLE;
DELETE FROM auth.users WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.activity_log WHERE owner_id = 'aaaaaaaa-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'history left after account deletion';
  END IF;
  RAISE NOTICE 'OK account deletion removes history (no orphan rows)';
END $$;
ROLLBACK;
