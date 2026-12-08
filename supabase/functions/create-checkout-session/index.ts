// Starts a Stripe Checkout for MAISTRO PRO (10 €/month). Test mode unless the owner sets
// STRIPE_ALLOW_LIVE=true. The app trial is honoured (no charge before it ends, no extra free month).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Stripe from "npm:stripe@14.25.0";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { corsHeaders, json } from "../_shared/cors.ts";
import { canStartCheckout, checkoutTrialEnd, isPlanId, priceForPlan, SELLING_PLAN, stripeKeyCheck } from "../_shared/billing/billing.ts";

const env = (k: string) => Deno.env.get(k);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const keyCheck = stripeKeyCheck(env);
  if (!keyCheck.ok) return json(req, { error: keyCheck.error }, 503);

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(req, { error: "unauthorized" }, 401);
  const admin = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: { user }, error: userError } = await admin.auth.getUser(jwt);
  if (userError || !user) return json(req, { error: "unauthorized" }, 401);

  let body: { plan?: unknown } = {};
  try { body = await req.json(); } catch { /* empty body → default plan */ }
  const plan = body.plan === undefined ? SELLING_PLAN : body.plan;
  if (!isPlanId(plan)) return json(req, { error: "invalid_plan" }, 400);
  const priceId = priceForPlan(plan, env);
  if (!priceId) return json(req, { error: "price_not_configured" }, 503);

  const { data: existing } = await admin
    .from("subscriptions")
    .select("status, trial_end, stripe_customer_id, stripe_subscription_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!canStartCheckout(existing)) return json(req, { error: "already_subscribed" }, 409);

  try {
    const stripe = new Stripe(keyCheck.key, { apiVersion: "2024-06-20" });
    let customerId = existing?.stripe_customer_id as string | null | undefined;
    if (!customerId) {
      // idempotency key: a double tap never creates two Stripe customers
      const customer = await stripe.customers.create(
        { email: user.email, metadata: { supabase_user_id: user.id } },
        { idempotencyKey: `maistro-customer-${user.id}` },
      );
      customerId = customer.id;
      // remember the customer; a user without a row gets 'incomplete' (no access) until Stripe confirms
      const link = existing
        ? admin.from("subscriptions").update({ stripe_customer_id: customerId }).eq("user_id", user.id)
        : admin.from("subscriptions").insert({ user_id: user.id, stripe_customer_id: customerId, status: "incomplete" });
      const { error: linkError } = await link;
      if (linkError) console.error("link customer", linkError.message);
    }

    const siteUrl = (env("SITE_URL") ?? "").replace(/\/$/, "");
    if (!siteUrl) return json(req, { error: "site_url_not_configured" }, 503);
    const trialEnd = checkoutTrialEnd(existing?.trial_end as string | null, !!existing?.stripe_subscription_id);

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: user.id,
      allow_promotion_codes: true,
      subscription_data: {
        metadata: { supabase_user_id: user.id, plan },
        ...(trialEnd ? { trial_end: trialEnd } : {}),
      },
      success_url: `${siteUrl}/paywall?billing=success`,
      cancel_url: `${siteUrl}/paywall?billing=cancelled`,
      metadata: { supabase_user_id: user.id, plan },
    });
    return json(req, { url: session.url, mode: keyCheck.mode });
  } catch (err) {
    console.error("create-checkout-session", err);
    return json(req, { error: "stripe_error" }, 502);
  }
});
