-- Sites stage 7: overload protection for AI. A request takes a slot before OpenAI is called and gives
-- it back afterwards. Limits (app_config.ai_capacity): concurrent requests for the whole service and per
-- user. A slot that is never released (crashed function) expires after 90 s, longer than the 45 s AI
-- timeout, so a crash can never lock the service. Server-only (service_role).

INSERT INTO public.app_config (key, value) VALUES
  ('ai_capacity', '{"max_concurrent": 40, "max_concurrent_per_user": 2, "retry_after_s": 5}')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ai_inflight (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_inflight_owner_idx ON public.ai_inflight (owner_id);
CREATE INDEX IF NOT EXISTS ai_inflight_started_idx ON public.ai_inflight (started_at);
ALTER TABLE public.ai_inflight ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_inflight FROM anon, authenticated;
GRANT SELECT ON public.ai_inflight TO authenticated;  -- own rows only (policy below); writes: server
GRANT ALL ON public.ai_inflight TO service_role;
DROP POLICY IF EXISTS ai_inflight_select_own ON public.ai_inflight;
CREATE POLICY ai_inflight_select_own ON public.ai_inflight FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

-- Returns the slot id, or NULL when the service or this user is at capacity.
CREATE OR REPLACE FUNCTION public.ai_acquire_slot(p_user uuid)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cfg jsonb := coalesce((SELECT value FROM public.app_config WHERE key = 'ai_capacity'), '{}'::jsonb);
  max_all integer := coalesce((cfg ->> 'max_concurrent')::integer, 40);
  max_user integer := coalesce((cfg ->> 'max_concurrent_per_user')::integer, 2);
  slot uuid;
BEGIN
  -- one acquirer at a time, so two requests cannot both take the last slot
  PERFORM pg_advisory_xact_lock(hashtext('maistro_ai_slots'));
  DELETE FROM public.ai_inflight WHERE started_at < now() - interval '90 seconds';
  IF (SELECT count(*) FROM public.ai_inflight) >= max_all
     OR (SELECT count(*) FROM public.ai_inflight WHERE owner_id = p_user) >= max_user THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.ai_inflight (owner_id) VALUES (p_user) RETURNING id INTO slot;
  RETURN slot;
END;
$$;

CREATE OR REPLACE FUNCTION public.ai_release_slot(p_slot uuid)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.ai_inflight WHERE id = p_slot;
$$;

REVOKE ALL ON FUNCTION public.ai_acquire_slot(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_release_slot(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_acquire_slot(uuid), public.ai_release_slot(uuid) TO service_role;
