import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Provider = "email_resend" | "whatsapp_cloud" | "paystack";
type RequestBody = {
  action?: "save" | "status" | "disconnect";
  provider?: Provider;
  secret?: string;
  from_email?: string;
  phone_number_id?: string;
  display_phone_number?: string;
  graph_version?: string;
};

Deno.serve(async (req: Request) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...cors, "Content-Type": "application/json" },
  });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to manage integrations." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Integration service is unavailable." }, 503);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const user = authData.user;
  if (authError || !user) return json({ error: "Your session is invalid. Sign in again." }, 401);

  const { data: profile } = await admin.from("profiles")
    .select("workspace_id,role,is_active").eq("id", user.id).maybeSingle();
  if (!profile?.workspace_id || !profile.is_active || !["admin", "super_admin"].includes(profile.role)) {
    return json({ error: "Only active workspace admins can manage provider connections." }, 403);
  }

  let body: RequestBody;
  try { body = await req.json(); } catch { return json({ error: "Invalid integration request." }, 400); }
  const action = body.action || "status";

  if (action === "status") {
    const { data, error } = await admin.rpc("list_workspace_integrations", { p_workspace_id: profile.workspace_id });
    if (error) return json({ error: "Could not load integration status." }, 500);
    return json({ ok: true, integrations: data || [] });
  }

  const provider = body.provider;
  if (!provider || !["email_resend", "whatsapp_cloud", "paystack"].includes(provider)) {
    return json({ error: "Choose a supported provider." }, 400);
  }

  if (action === "disconnect") {
    const { error } = await admin.rpc("delete_workspace_integration", {
      p_workspace_id: profile.workspace_id, p_provider: provider,
    });
    if (error) return json({ error: "Could not disconnect this provider." }, 500);
    if (provider === "whatsapp_cloud") await admin.from("workspace_whatsapp_numbers").delete().eq("workspace_id", profile.workspace_id);
    return json({ ok: true, disconnected: provider });
  }

  if (action !== "save") return json({ error: "Unsupported integration action." }, 400);
  const secret = (body.secret || "").trim();
  if (secret.length < 8 || secret.length > 8192) return json({ error: "Enter a valid provider credential." }, 400);

  let config: Record<string, string> = {};
  if (provider === "email_resend") {
    const fromEmail = (body.from_email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) return json({ error: "Enter a valid verified sender email address." }, 400);
    if (!secret.startsWith("re_")) return json({ error: "That does not look like a Resend API key." }, 400);
    config = { from_email: fromEmail };
  } else if (provider === "whatsapp_cloud") {
    const phoneNumberId = (body.phone_number_id || "").trim();
    const displayPhoneNumber = (body.display_phone_number || "").trim();
    const graphVersion = (body.graph_version || "v26.0").trim();
    if (!/^\d{5,30}$/.test(phoneNumberId)) return json({ error: "Enter the numeric Meta WhatsApp Phone Number ID." }, 400);
    if (!/^v\d+\.\d+$/.test(graphVersion)) return json({ error: "Enter a valid Meta Graph API version, such as v26.0." }, 400);
    config = { phone_number_id: phoneNumberId, display_phone_number: displayPhoneNumber, graph_version: graphVersion };
  } else if (provider === "paystack") {
    if (!/^sk_(test|live)_/.test(secret)) return json({ error: "Use a Paystack test or live secret key. Never enter a public key here." }, 400);
    config = { mode: secret.startsWith("sk_live_") ? "live" : "test" };
  }

  const { error } = await admin.rpc("set_workspace_integration_secret", {
    p_workspace_id: profile.workspace_id,
    p_provider: provider,
    p_secret: secret,
    p_config: config,
    p_connected_by: user.id,
  });
  if (error) return json({ error: "Could not securely save this provider connection. " + error.message }, 500);
  if (provider === "whatsapp_cloud") {
    const { error: numberError } = await admin.from("workspace_whatsapp_numbers").upsert({
      workspace_id: profile.workspace_id,
      phone_number_id: config.phone_number_id,
      display_phone_number: config.display_phone_number || null,
      created_by: user.id,
    }, { onConflict: "workspace_id" });
    if (numberError) return json({ error: "Credential saved, but the WhatsApp webhook number mapping could not be updated." }, 500);
  }
  return json({ ok: true, provider, config, secret_saved: true });
});
