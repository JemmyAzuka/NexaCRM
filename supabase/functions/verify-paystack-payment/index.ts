import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
  if (!token) return json({ error: "Sign in to verify this payment." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return json({ error: "Online payment service is unavailable." }, 503);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const caller = authData.user;
  if (authError || !caller) return json({ error: "Your session is invalid. Sign in again." }, 401);

  const { data: profile } = await admin.from("profiles")
    .select("id,workspace_id,role,is_active").eq("id", caller.id).maybeSingle();
  if (!profile?.workspace_id || !profile.is_active || !["admin", "super_admin", "accountant"].includes(profile.role)) {
    return json({ error: "Only active workspace finance users can verify invoice payments." }, 403);
  }
  const { data: paymentConnection, error: connectionError } = await admin.rpc("get_workspace_integration_secret", {
    p_workspace_id: profile.workspace_id, p_provider: "paystack",
  });
  const paystackSecret = paymentConnection?.[0]?.provider_secret;
  if (connectionError || !paystackSecret) return json({ error: "Connect this workspace's Paystack account in Workspace Settings before verification." }, 503);

  let body: { invoice_id?: string; reference?: string };
  try { body = await req.json(); } catch { return json({ error: "Provide a valid verification request." }, 400); }
  const invoiceId = body.invoice_id;
  const reference = (body.reference || "").trim();
  if (!invoiceId || !reference || reference.length > 100) return json({ error: "Invoice and Paystack reference are required." }, 400);

  const verifiedResponse = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
    headers: { Authorization: "Bearer " + paystackSecret },
  });
  const verified = await verifiedResponse.json();
  if (!verifiedResponse.ok || !verified.status || !verified.data) return json({ error: "Paystack could not verify this transaction." }, 502);
  const transaction = verified.data;
  const metadata = typeof transaction.metadata === "string"
    ? (() => { try { return JSON.parse(transaction.metadata); } catch { return {}; } })()
    : (transaction.metadata || {});

  if (transaction.status !== "success") return json({ error: "Paystack reports that this transaction was not successful." }, 400);
  if (transaction.reference !== reference || transaction.currency !== "NGN" ||
      metadata.invoice_id !== invoiceId || metadata.workspace_id !== profile.workspace_id ||
      Number(metadata.amount_kobo) !== Number(transaction.amount)) {
    return json({ error: "The verified payment details do not match this invoice." }, 400);
  }

  const userClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: paymentId, error: recordError } = await userClient.rpc("record_paystack_invoice_payment", {
    target_invoice_id: invoiceId,
    payment_amount: Number(transaction.amount) / 100,
    payment_reference: reference,
  });
  if (recordError) return json({ error: recordError.message }, 400);
  return json({ ok: true, payment_id: paymentId, reference });
});
