-- AI Router (Sites stage 4): which model tier served the request (economy | vision | pro).
-- Additive; existing rows get NULL (pre-router, single model).
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS tier text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_usage_tier_check') THEN
    ALTER TABLE public.ai_usage ADD CONSTRAINT ai_usage_tier_check CHECK (tier IS NULL OR tier IN ('economy', 'vision', 'pro'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ai_usage_created_tier_idx ON public.ai_usage (created_at, tier);
