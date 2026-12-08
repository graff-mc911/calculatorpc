// Stripe → subscriptions. Signature-verified, idempotent (stripe_events), order-independent
// (always re-reads the subscription from Stripe). Logic: ../_shared/billing/billing.ts
import Stripe from "npm:stripe@14.25.0";
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { handleStripeEvent, stripeKeyCheck, type StripeEventLike, type StripeSubscriptionLike } from "../_shared/billing/billing.ts";

const env = (k: string) => Deno.env.get(k);

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method_not_allowed", { status: 405 });
  const keyCheck = stripeKeyCheck(env);
  const secret = env("STRIPE_WEBHOOK_SECRET");
  if (!keyCheck.ok || !secret) {
    // 500 → Stripe keeps retrying until the owner finishes configuration; nothing is lost.
    return new Response(keyCheck.ok ? "webhook_secret_missing" : keyCheck.error, { status: 500 });
  }
  const stripe = new Stripe(keyCheck.key, { apiVersion: "2024-06-20" });

  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("missing_signature", { status: 400 });
  const body = await req.text(); // raw body is required for the signature check
  let event: StripeEventLike;
  try {
    event = (await stripe.webhooks.constructEventAsync(body, signature, secret)) as unknown as StripeEventLike;
  } catch {
    return new Response("bad_signature", { status: 400 });
  }

  const admin = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const result = await handleStripeEvent(event, {
    env,
    async claimEvent(id, type) {
      const { data, error } = await admin.rpc("maistro_claim_stripe_event", { p_id: id, p_type: type });
      if (error) throw new Error(`claim: ${error.message}`);
      return data === true;
    },
    async finishEvent(id, ok, error) {
      await admin.rpc("maistro_finish_stripe_event", { p_id: id, p_ok: ok, p_error: error ?? null });
    },
    async retrieveSubscription(id) {
      return (await stripe.subscriptions.retrieve(id)) as unknown as StripeSubscriptionLike;
    },
    async userIdForCustomer(customerId) {
      const { data } = await admin.from("subscriptions").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
      return (data?.user_id as string | undefined) ?? null;
    },
    async upsertSubscription(row) {
      const { error } = await admin.from("subscriptions").upsert(row, { onConflict: "user_id" });
      if (error) throw new Error(`upsert: ${error.message}`);
    },
  }).catch(() => ({ status: 500, body: "retry" }));

  return new Response(result.body, { status: result.status });
});
