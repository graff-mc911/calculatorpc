-- Sites stage 6: PRO 10 €/month quotas from app_config.plan_limits (owner-editable), extra packs,
-- and a storage cap enforced by RLS. Additive only: no existing row or policy is removed.
--   plan_quota_state(user)  service_role: plan, used/limit for AI requests, receipt scans, storage, AI budget
--   my_quota()              the signed-in user's own state (shown on the subscription page)
--   usage_packs             extra packs (written only by the server, e.g. after a paid Stripe Checkout)
--   storage.objects         RESTRICTIVE insert policy: no new uploads once the user is at the storage limit
-- A plan without an entry in plan_limits (e.g. 'none' for users without a subscription) has no quota,
-- so existing accounts keep working exactly as before until the owner sets one.

CREATE TABLE IF NOT EXISTS public.usage_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('ai_requests', 'receipt_scans', 'storage_gb')),
  amount integer NOT NULL CHECK (amount > 0 AND amount <= 100000),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,           -- NULL: until used up / no expiry (storage packs: while paid)
  source text NOT NULL CHECK (source IN ('stripe', 'owner_grant')),
  stripe_checkout_session_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE INDEX IF NOT EXISTS usage_packs_user_idx ON public.usage_packs (user_id, kind, valid_until);
ALTER TABLE public.usage_packs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS usage_packs_select_own ON public.usage_packs;
CREATE POLICY usage_packs_select_own ON public.usage_packs FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
REVOKE INSERT, UPDATE, DELETE ON public.usage_packs FROM anon, authenticated;
GRANT SELECT ON public.usage_packs TO authenticated;
GRANT ALL ON public.usage_packs TO service_role;
DROP TRIGGER IF EXISTS usage_packs_touch ON public.usage_packs;
CREATE TRIGGER usage_packs_touch BEFORE UPDATE ON public.usage_packs
  FOR EACH ROW EXECUTE FUNCTION public.maistro_touch_updated_at();

-- Same rule as planFromSubscription() in supabase/functions/_shared/ai/limits.ts.
CREATE OR REPLACE FUNCTION public.user_plan(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT CASE
      WHEN s.status IN ('active', 'past_due') THEN 'pro'
      WHEN s.status = 'trialing' AND s.trial_end > now() THEN 'trial'
      ELSE 'none' END
    FROM public.subscriptions s WHERE s.user_id = p_user LIMIT 1), 'none');
$$;
REVOKE ALL ON FUNCTION public.user_plan(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_plan(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.user_storage_bytes(p_user uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
  FROM storage.objects o
  WHERE o.owner_id = p_user::text OR o.owner = p_user;
$$;
REVOKE ALL ON FUNCTION public.user_storage_bytes(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_storage_bytes(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.plan_quota_state(p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  plan text := public.user_plan(p_user);
  lim jsonb := (SELECT value -> plan FROM public.app_config WHERE key = 'plan_limits');
  m_start timestamptz := date_trunc('month', now());
  ai_used integer;
  scans_used integer;
  spent_micros bigint;
  pack_ai integer;
  pack_scans integer;
  pack_gb integer;
  gb numeric;
BEGIN
  SELECT count(*) FILTER (WHERE mode <> 'receipt' AND status IN ('ok', 'invalid_output')),
         count(*) FILTER (WHERE mode = 'receipt' AND status IN ('ok', 'invalid_output')),
         coalesce(sum(cost_micros), 0)
    INTO ai_used, scans_used, spent_micros
    FROM public.ai_usage WHERE owner_id = p_user AND created_at >= m_start;
  -- packs: AI/scan packs count for the month they are valid in; storage packs while valid
  SELECT coalesce(sum(amount) FILTER (WHERE kind = 'ai_requests'), 0),
         coalesce(sum(amount) FILTER (WHERE kind = 'receipt_scans'), 0),
         coalesce(sum(amount) FILTER (WHERE kind = 'storage_gb'), 0)
    INTO pack_ai, pack_scans, pack_gb
    FROM public.usage_packs
   WHERE user_id = p_user AND valid_from <= now() AND (valid_until IS NULL OR valid_until > now());
  gb := (lim ->> 'storage_gb')::numeric;
  RETURN jsonb_build_object(
    'plan', plan,
    'ai_requests', jsonb_build_object('used', ai_used,
       'limit', CASE WHEN lim ? 'ai_requests_month' THEN (lim ->> 'ai_requests_month')::integer + pack_ai END),
    'receipt_scans', jsonb_build_object('used', scans_used,
       'limit', CASE WHEN lim ? 'receipt_scans_month' THEN (lim ->> 'receipt_scans_month')::integer + pack_scans END),
    'storage_bytes', jsonb_build_object('used', public.user_storage_bytes(p_user),
       'limit', CASE WHEN gb IS NOT NULL THEN ((gb + pack_gb) * 1073741824)::bigint END),
    'ai_budget_micros', jsonb_build_object('used', spent_micros,
       'limit', CASE WHEN lim ? 'ai_budget_usd' THEN ((lim ->> 'ai_budget_usd')::numeric * 1000000)::bigint END),
    'packs', jsonb_build_object('ai_requests', pack_ai, 'receipt_scans', pack_scans, 'storage_gb', pack_gb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.plan_quota_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan_quota_state(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.my_quota()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN NULL ELSE public.plan_quota_state(auth.uid()) END;
$$;
REVOKE ALL ON FUNCTION public.my_quota() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_quota() TO authenticated, service_role;

-- Storage cap: checked before each upload. The size of the file being uploaded is not known to the
-- policy, so the cap can be exceeded by at most one file (≤ the bucket's file size limit).
CREATE OR REPLACE FUNCTION public.storage_upload_allowed()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE q jsonb; lim bigint;
BEGIN
  IF auth.uid() IS NULL THEN RETURN true; END IF;  -- other policies decide for anon
  q := public.plan_quota_state(auth.uid());
  lim := (q -> 'storage_bytes' ->> 'limit')::bigint;
  RETURN lim IS NULL OR (q -> 'storage_bytes' ->> 'used')::bigint < lim;
END;
$$;
REVOKE ALL ON FUNCTION public.storage_upload_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_upload_allowed() TO authenticated, service_role;

DROP POLICY IF EXISTS "storage quota" ON storage.objects;
CREATE POLICY "storage quota" ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.storage_upload_allowed());

CREATE INDEX IF NOT EXISTS ai_usage_owner_mode_month_idx ON public.ai_usage (owner_id, created_at, mode);
