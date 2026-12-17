-- Signup as Supabase Auth does it: INSERT INTO auth.users runs as supabase_auth_admin, which has no
-- rights on public tables. Every AFTER INSERT trigger on auth.users must still succeed, or signup
-- returns 500 (found 2026-12-17 with a local `supabase start`; fixed in 20261217100000).
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL ROLE supabase_auth_admin;
INSERT INTO auth.users (id, email) VALUES ('cccccccc-0000-4000-8000-000000000003', 'signup@test.local');
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.subscriptions
                 WHERE user_id = 'cccccccc-0000-4000-8000-000000000003' AND status = 'trialing' AND trial_end > now() + interval '29 days') THEN
    RAISE EXCEPTION 'signup did not create a 30-day trial subscription';
  END IF;
  RAISE NOTICE 'OK signup as supabase_auth_admin creates a 30-day trial';
END $$;
DO $$ BEGIN
  IF has_function_privilege('authenticated', 'public.handle_new_user_trial()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.handle_new_user_trial()', 'EXECUTE') THEN
    RAISE EXCEPTION 'API roles can execute handle_new_user_trial';
  END IF;
  RAISE NOTICE 'OK API roles cannot execute the trigger function';
END $$;
ROLLBACK;
