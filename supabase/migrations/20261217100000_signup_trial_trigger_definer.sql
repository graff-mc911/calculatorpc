/*
  # Signup: the trial trigger must run as its owner

  Found 2026-12-17 on a local Supabase stack (supabase start, all migrations from scratch):
  POST /auth/v1/signup returned 500 "permission denied for table subscriptions".

  Cause: migration 20260502185312 switched handle_new_user_trial() to SECURITY INVOKER.
  The trigger fires on INSERT into auth.users, which Supabase Auth performs as the role
  supabase_auth_admin. That role has no rights on public.subscriptions, so the INSERT
  fails and the whole signup transaction is rolled back.

  Fix: SECURITY DEFINER with a fixed, empty search_path and schema-qualified names
  (the usual Supabase pattern for auth.users triggers). It is a trigger function, so
  PostgREST cannot call it as an RPC; EXECUTE is still revoked from the API roles.
  Additive and idempotent: CREATE OR REPLACE, no data changes.
*/

CREATE OR REPLACE FUNCTION public.handle_new_user_trial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.subscriptions (user_id, status, trial_end, updated_at)
  VALUES (NEW.id, 'trialing', now() + interval '30 days', now())
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user_trial() FROM PUBLIC, anon, authenticated;
