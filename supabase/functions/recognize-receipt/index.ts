// Receipt recognition. Secrets: OPENAI_API_KEY, AI_MODEL_ECONOMY / AI_MODEL_VISION / AI_MODEL_PRO (defaults in _shared/ai/models.ts).
// Same auth, CORS allow-list, subscription limits and usage accounting as ai-router.
import { createClient } from "npm:@supabase/supabase-js@2.100.0";
import { corsHeaders, json } from "../_shared/cors.ts";
import { modelsFromEnv } from "../_shared/ai/models.ts";
import { sanitizePrices } from "../_shared/ai/pricing.ts";
import { OpenAiProvider } from "../_shared/ai/openai.ts";
import { planFromSubscription } from "../_shared/ai/limits.ts";
import { handleReceiptRequest } from "../_shared/receipt/handler.ts";

const MAX_BODY_BYTES = 8 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return json(req, { error: "too_large" }, 413);

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return json(req, { error: "OPENAI_API_KEY not configured" }, 503);

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(req, { error: "unauthorized" }, 401);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: { user }, error } = await admin.auth.getUser(jwt);
  if (error || !user) return json(req, { error: "unauthorized" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "bad_json" }, 400);
  }

  const { data: sub } = await admin.from("subscriptions").select("status, trial_end").eq("user_id", user.id).maybeSingle();
  const { data: counters, error: cErr } = await admin.rpc("ai_usage_counters", { p_owner: user.id });
  if (cErr) {
    console.error("ai_usage_counters failed", cErr.code);
    return json(req, { error: "usage_unavailable" }, 503);
  }
  const c = Array.isArray(counters) ? counters[0] : counters;

  const models = modelsFromEnv((name) => Deno.env.get(name));
  // Owner-wide AI budget (app_config.budget); also records 50/75/90/100 % alerts. Fail closed only on
  // a real "blocked" answer: if the function is missing (migration not applied yet) AI keeps working.
  const { data: gb, error: gbErr } = await admin.rpc("ai_global_budget_state");
  if (gbErr) console.error("ai_global_budget_state failed", gbErr.code);
  const globalBlocked = Boolean((Array.isArray(gb) ? gb[0] : gb)?.blocked);
  // Per-client quotas (app_config.plan_limits + packs). Missing function → built-in limits only.
  const { data: quota, error: qErr } = await admin.rpc("plan_quota_state", { p_user: user.id });
  const { data: priceRow } = await admin.from("app_config").select("value").eq("key", "ai_prices").maybeSingle();
  if (qErr) console.error("plan_quota_state failed", qErr.code);
  const out = await handleReceiptRequest(body, {
    provider: new OpenAiProvider(apiKey, models.economy),
    models,
    globalBlocked,
    quota: qErr ? null : quota,
    prices: sanitizePrices(priceRow?.value),
    slots: {
      // Missing function (migration not applied) → no slot limit rather than refusing every request.
      acquire: async () => {
        const { data: slot, error: sErr } = await admin.rpc("ai_acquire_slot", { p_user: user.id });
        if (sErr) {
          console.error("ai_acquire_slot failed", sErr.code);
          return "unlimited";
        }
        return typeof slot === "string" ? slot : null;
      },
      release: async (slot) => {
        if (slot === "unlimited") return;
        const { error: rErr } = await admin.rpc("ai_release_slot", { p_slot: slot });
        if (rErr) console.error("ai_release_slot failed", rErr.code);
      },
    },
    plan: planFromSubscription(sub?.status, sub?.trial_end ?? null),
    counters: {
      lastMinute: Number(c?.last_minute ?? 0),
      today: Number(c?.today ?? 0),
      monthCostMicros: Number(c?.month_cost_micros ?? 0),
    },
    today: new Date().toISOString().slice(0, 10),
    recordUsage: async (u) => {
      const { error: insErr } = await admin.from("ai_usage").insert({ owner_id: user.id, ...u });
      if (insErr) console.error("ai_usage insert failed", insErr.code);
    },
  });
  return json(req, out.body, out.status);
});
