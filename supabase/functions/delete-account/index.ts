// Deletes the caller's account and all their data. Irreversible.
// Guards: valid JWT, explicit confirm text, recent sign-in (≤15 min), no active paid subscription.
import { createClient } from "npm:@supabase/supabase-js@2.100.0";
import { corsHeaders, json } from "../_shared/cors.ts";

const BUCKETS = ["scanned-documents", "company-logos", "invoice-pdfs", "uploaded-invoices", "project-files"];
// Tables created outside migrations (no FK cascade guaranteed) — deleted explicitly.
const EXTRA_TABLES = ["expense_document_items", "expense_documents", "company_profile"];
const RECENT_LOGIN_MS = 15 * 60 * 1000;

async function listAll(admin: ReturnType<typeof createClient>, bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  const stack = [prefix];
  while (stack.length) {
    const dir = stack.pop()!;
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(bucket).list(dir, { limit: 1000, offset });
      if (error || !data?.length) break;
      for (const item of data) {
        const path = `${dir}/${item.name}`;
        if (item.id === null) stack.push(path); // folder
        else out.push(path);
      }
      if (data.length < 1000) break;
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(req, { error: "unauthorized" }, 401);

  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
  const { data: { user }, error: userErr } = await userClient.auth.getUser(jwt);
  if (userErr || !user) return json(req, { error: "unauthorized" }, 401);

  let body: { confirm?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "bad_request" }, 400);
  }
  if (body.confirm !== "DELETE") return json(req, { error: "confirm_required" }, 400);

  const lastSignIn = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : 0;
  if (!lastSignIn || Date.now() - lastSignIn > RECENT_LOGIN_MS) {
    return json(req, { error: "reauth_required" }, 401);
  }

  const admin = createClient(url, service, { auth: { persistSession: false } });

  const { data: sub } = await admin
    .from("subscriptions")
    .select("status, stripe_subscription_id, cancel_at_period_end")
    .eq("user_id", user.id)
    .maybeSingle();
  if (sub?.stripe_subscription_id && ["active", "trialing", "past_due"].includes(sub.status) && !sub.cancel_at_period_end) {
    return json(req, { error: "active_subscription" }, 409);
  }

  for (const bucket of BUCKETS) {
    const paths = await listAll(admin, bucket, user.id);
    for (let i = 0; i < paths.length; i += 100) {
      await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    }
  }

  for (const table of EXTRA_TABLES) {
    const { error } = await admin.from(table).delete().eq("user_id", user.id);
    // 42P01 = table does not exist in this environment; anything else is a real failure.
    if (error && error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("delete-account table cleanup failed", table, error.code);
      return json(req, { error: "cleanup_failed" }, 500);
    }
  }

  // Remaining user tables reference auth.users ON DELETE CASCADE.
  const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
  if (delErr) {
    console.error("delete-account deleteUser failed", delErr.status);
    return json(req, { error: "delete_failed" }, 500);
  }
  return json(req, { ok: true });
});
