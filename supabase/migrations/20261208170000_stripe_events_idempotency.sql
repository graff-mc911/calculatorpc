/*
  MAISTRO stage 16 — idempotent Stripe webhooks.

  Stripe delivers each event at least once and may retry or send duplicates concurrently.
  stripe_events records every event id; maistro_claim_stripe_event() lets exactly one delivery
  process it. A failed attempt is marked 'failed' and is claimed again on Stripe's retry.
  Only the service role (Edge Function) can touch this table — no client policies at all.

  Rollback: DROP FUNCTION public.maistro_claim_stripe_event(text, text);
            DROP FUNCTION public.maistro_finish_stripe_event(text, boolean, text);
            DROP TABLE public.stripe_events;
*/
CREATE TABLE IF NOT EXISTS public.stripe_events (
  id text PRIMARY KEY CHECK (id ~ '^evt_[A-Za-z0-9_]+$'),
  type text NOT NULL,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'processed', 'failed')),
  attempts integer NOT NULL DEFAULT 1,
  error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_events FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.maistro_claim_stripe_event(p_id text, p_type text)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
DECLARE claimed boolean := false;
BEGIN
  INSERT INTO public.stripe_events (id, type) VALUES (p_id, p_type)
  ON CONFLICT (id) DO NOTHING;
  IF FOUND THEN RETURN true; END IF;
  -- retry of a failed attempt, or a 'processing' attempt that died (> 5 min old)
  UPDATE public.stripe_events
     SET status = 'processing', attempts = attempts + 1, updated_at = now()
   WHERE id = p_id
     AND (status = 'failed' OR (status = 'processing' AND updated_at < now() - interval '5 minutes'))
  RETURNING true INTO claimed;
  RETURN coalesce(claimed, false);
END $$;

CREATE OR REPLACE FUNCTION public.maistro_finish_stripe_event(p_id text, p_ok boolean, p_error text DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path = public AS $$
  UPDATE public.stripe_events
     SET status = CASE WHEN p_ok THEN 'processed' ELSE 'failed' END, error = p_error, updated_at = now()
   WHERE id = p_id;
$$;

REVOKE ALL ON FUNCTION public.maistro_claim_stripe_event(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.maistro_finish_stripe_event(text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maistro_claim_stripe_event(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.maistro_finish_stripe_event(text, boolean, text) TO service_role;
GRANT ALL ON public.stripe_events TO service_role;

CREATE INDEX IF NOT EXISTS subscriptions_customer_idx ON public.subscriptions (stripe_customer_id);
