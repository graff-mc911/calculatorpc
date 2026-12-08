-- MAISTRO stage 5: AI usage accounting (tokens, cost, rate limits).
-- Stores metadata only: never prompts, images or answers.
-- NOT applied to production yet: test on a separate database first.

CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode text NOT NULL,
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cost_micros bigint NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),
  status text NOT NULL CHECK (status IN ('ok', 'invalid_output', 'timeout', 'upstream_error')),
  latency_ms integer NOT NULL DEFAULT 0,
  image_count smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_usage_owner_created_idx ON public.ai_usage (owner_id, created_at DESC);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

-- Users may read their own usage; only the service role (Edge Function) writes.
DROP POLICY IF EXISTS ai_usage_select_own ON public.ai_usage;
CREATE POLICY ai_usage_select_own ON public.ai_usage
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

REVOKE INSERT, UPDATE, DELETE ON public.ai_usage FROM anon, authenticated;

-- Counters for rate limiting and monthly cost cap. Callable by service role only.
CREATE OR REPLACE FUNCTION public.ai_usage_counters(p_owner uuid)
RETURNS TABLE (last_minute integer, today integer, month_cost_micros bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    count(*) FILTER (WHERE created_at > now() - interval '1 minute')::integer,
    count(*) FILTER (WHERE created_at > date_trunc('day', now()))::integer,
    coalesce(sum(cost_micros) FILTER (WHERE created_at > date_trunc('month', now())), 0)::bigint
  FROM public.ai_usage
  WHERE owner_id = p_owner
    AND created_at > date_trunc('month', now()) - interval '1 day';
$$;

REVOKE ALL ON FUNCTION public.ai_usage_counters(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_usage_counters(uuid) TO service_role;
