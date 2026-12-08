// Stripe Customer Portal: cancel, change card, download invoices — hosted by Stripe.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Stripe from "npm:stripe@14.25.0";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { corsHeaders, json } from "../_shared/cors.ts";
import { stripeKeyCheck } from "../_shared/billing/billing.ts";

const env = (k: string) => Deno.env.get(k);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const keyCheck = stripeKeyCheck(env);
  if (!keyCheck.ok) return json(req, { error: keyCheck.error }, 503);

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const admin = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: { user }, error } = await admin.auth.getUser(jwt);
  if (error || !user) return json(req, { error: "unauthorized" }, 401);

  const { data: sub } = await admin.from("subscriptions").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
  if (!sub?.stripe_customer_id) return json(req, { error: "no_customer" }, 404);
  const siteUrl = (env("SITE_URL") ?? "").replace(/\/$/, "");
  if (!siteUrl) return json(req, { error: "site_url_not_configured" }, 503);
  try {
    const stripe = new Stripe(keyCheck.key, { apiVersion: "2024-06-20" });
    const portal = await stripe.billingPortal.sessions.create({ customer: sub.stripe_customer_id, return_url: `${siteUrl}/paywall` });
    return json(req, { url: portal.url });
  } catch (err) {
    console.error("billing-portal", err);
    return json(req, { error: "stripe_error" }, 502);
  }
});
