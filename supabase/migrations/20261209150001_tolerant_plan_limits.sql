-- Codex review on PR #30: plan_quota_state() cast owner-entered limits straight to integer, so a value such
-- as 200.5 (or any non-number) raised an error for every user on that plan, which also blocked uploads and
-- switched off quota checks in the Edge Functions. Limits are now read tolerantly: a fraction is rounded down,
-- a negative or non-numeric value counts as "no limit set" for that item. The panel also validates input.

CREATE OR REPLACE FUNCTION public.maistro_jsonb_num(j jsonb, k text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN jsonb_typeof(j -> k) = 'number' AND (j ->> k)::numeric >= 0 THEN (j ->> k)::numeric END;
$$;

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
  gb := public.maistro_jsonb_num(lim, 'storage_gb');
  RETURN jsonb_build_object(
    'plan', plan,
    'ai_requests', jsonb_build_object('used', ai_used,
       'limit', floor(public.maistro_jsonb_num(lim, 'ai_requests_month'))::integer + pack_ai),
    'receipt_scans', jsonb_build_object('used', scans_used,
       'limit', floor(public.maistro_jsonb_num(lim, 'receipt_scans_month'))::integer + pack_scans),
    'storage_bytes', jsonb_build_object('used', public.user_storage_bytes(p_user),
       'limit', CASE WHEN gb IS NOT NULL THEN ((gb + pack_gb) * 1073741824)::bigint END),
    'ai_budget_micros', jsonb_build_object('used', spent_micros,
       'limit', (public.maistro_jsonb_num(lim, 'ai_budget_usd') * 1000000)::bigint),
    'packs', jsonb_build_object('ai_requests', pack_ai, 'receipt_scans', pack_scans, 'storage_gb', pack_gb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.plan_quota_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan_quota_state(uuid) TO service_role;
