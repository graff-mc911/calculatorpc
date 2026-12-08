-- Object statuses, status history and calendar isolation between two users.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test.local');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);

INSERT INTO public.projects (id, user_id, name, status) VALUES
  ('aaaa0000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'A object', 'new');

DO $$ BEGIN
  -- legacy value still accepted (current production site writes 'draft')
  INSERT INTO public.projects (user_id, name, status) VALUES (auth.uid(), 'Legacy', 'draft');
  RAISE NOTICE 'OK legacy status draft still accepted';
  BEGIN
    INSERT INTO public.projects (user_id, name, status) VALUES (auth.uid(), 'Bad', 'done');
    RAISE EXCEPTION 'unknown status allowed';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK unknown status rejected'; END;
  BEGIN
    INSERT INTO public.projects (user_id, name, start_date, end_date) VALUES (auth.uid(), 'Dates', '2026-12-10', '2026-12-01');
    RAISE EXCEPTION 'end before start allowed';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK end_date before start_date rejected'; END;

  UPDATE public.projects SET status = 'awaiting_approval' WHERE id = 'aaaa0000-0000-4000-8000-00000000000a';
  UPDATE public.projects SET status = 'in_progress' WHERE id = 'aaaa0000-0000-4000-8000-00000000000a';
  UPDATE public.projects SET name = 'A object 2' WHERE id = 'aaaa0000-0000-4000-8000-00000000000a';
  IF (SELECT count(*) FROM public.project_status_history WHERE project_id = 'aaaa0000-0000-4000-8000-00000000000a') <> 2 THEN
    RAISE EXCEPTION 'history should have 2 rows';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_status_history WHERE from_status = 'new' AND to_status = 'awaiting_approval') THEN
    RAISE EXCEPTION 'history transition missing';
  END IF;
  RAISE NOTICE 'OK status changes logged (name change not logged)';
  IF (SELECT status_changed_at FROM public.projects WHERE id = 'aaaa0000-0000-4000-8000-00000000000a') IS NULL THEN
    RAISE EXCEPTION 'status_changed_at not set';
  END IF;
  RAISE NOTICE 'OK status_changed_at maintained';
  BEGIN
    INSERT INTO public.project_status_history (project_id, owner_id, to_status)
    VALUES ('aaaa0000-0000-4000-8000-00000000000a', auth.uid(), 'paid');
    RAISE EXCEPTION 'manual history insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK history cannot be forged by the client'; END;

  INSERT INTO public.calendar_events (project_id, title, event_date, start_time, end_time)
  VALUES ('aaaa0000-0000-4000-8000-00000000000a', 'Замір', '2026-12-12', '09:00', '10:00');
  IF (SELECT owner_id FROM public.calendar_events LIMIT 1) <> auth.uid() THEN RAISE EXCEPTION 'owner not defaulted'; END IF;
  RAISE NOTICE 'OK calendar event owner defaults to auth.uid()';
  BEGIN
    INSERT INTO public.calendar_events (title, event_date, start_time, end_time) VALUES ('x', '2026-12-12', '10:00', '09:00');
    RAISE EXCEPTION 'end before start allowed';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK event end before start rejected'; END;
END $$;

-- user B
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.calendar_events;
  IF n <> 0 THEN RAISE EXCEPTION 'B sees A events'; END IF;
  SELECT count(*) INTO n FROM public.project_status_history;
  IF n <> 0 THEN RAISE EXCEPTION 'B sees A history'; END IF;
  RAISE NOTICE 'OK user B sees no events or history of A';
  UPDATE public.calendar_events SET title = 'hacked';
  DELETE FROM public.calendar_events;
  BEGIN
    INSERT INTO public.calendar_events (project_id, title, event_date)
    VALUES ('aaaa0000-0000-4000-8000-00000000000a', 'spy', '2026-12-12');
    RAISE EXCEPTION 'B linked event to A object';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK cannot link event to another user''s object'; END;
  BEGIN
    INSERT INTO public.calendar_events (owner_id, title, event_date)
    VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'spoof', '2026-12-12');
    RAISE EXCEPTION 'owner spoof allowed';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK event owner spoof denied'; END;
END $$;

SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  IF (SELECT title FROM public.calendar_events LIMIT 1) <> 'Замір' THEN RAISE EXCEPTION 'B modified A event'; END IF;
  RAISE NOTICE 'OK B could not update or delete A event';
END $$;

ROLLBACK;
