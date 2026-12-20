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

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to continue." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Online payment service is unavailable." }, 503);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const caller = authData.user;
  if (authError || !caller) return json({ error: "Your session is invalid. Sign in again." }, 401);

  const { data: profile } = await admin.from("profiles")
    .select("id,workspace_id,role,is_active").eq("id", caller.id).maybeSingle();
  if (!profile?.workspace_id || !profile.is_active || !["admin", "super_admin", "accountant"].includes(profile.role)) {
    return json({ error: "Only active workspace finance users can start online payments." }, 403);
  }
  const { data: workspaceState } = await admin.from("workspaces").select("status").eq("id", profile.workspace_id).maybeSingle();
  if (workspaceState?.status !== "active") return json({ error: "This workspace is suspended. Contact NexaCRM support to restore access." }, 403);
  const { data: paymentConnection, error: connectionError } = await admin.rpc("get_workspace_integration_secret", {
    p_workspace_id: profile.workspace_id, p_provider: "paystack",
  });
  const paystackSecret = paymentConnection?.[0]?.provider_secret;
  if (connectionError || !paystackSecret) return json({ error: "Connect this workspace's Paystack account in Workspace Settings before checkout." }, 503);

  let body: { invoice_id?: string };
  try { body = await req.json(); } catch { return json({ error: "Provide a valid invoice request." }, 400); }
  if (!body.invoice_id) return json({ error: "Invoice is required." }, 400);

  const { data: invoice, error: invoiceError } = await admin.from("invoices")
    .select("id,workspace_id,invoice_number,amount,currency,status,customers(email)")
    .eq("id", body.invoice_id).eq("workspace_id", profile.workspace_id).maybeSingle();
  if (invoiceError || !invoice) return json({ error: "Invoice not found in your workspace." }, 404);
  if (invoice.status === "void") return json({ error: "A void invoice cannot be paid." }, 400);
  if (invoice.currency !== "NGN") return json({ error: "Paystack checkout is currently enabled for NGN invoices only." }, 400);

  const { data: payments, error: paymentsError } = await admin.from("payments")
    .select("amount").eq("invoice_id", invoice.id).eq("workspace_id", profile.workspace_id).eq("status", "paid");
  if (paymentsError) return json({ error: "Could not calculate the outstanding invoice balance." }, 500);
  const paid = (payments || []).reduce((sum, p) => sum + Number(p.amount), 0);
  const outstanding = Math.round((Number(invoice.amount) - paid) * 100) / 100;
  const amountKobo = Math.round(outstanding * 100);
  if (amountKobo <= 0) return json({ error: "This invoice has no outstanding balance." }, 400);

  const email = invoice.customers?.email || caller.email;
  if (!email) return json({ error: "Add an email address to the customer record or user account before checkout." }, 400);

  const origin = req.headers.get("origin");
  let callbackUrl: string | undefined;
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === "https:" || parsed.hostname === "localhost") {
        callbackUrl = new URL("/", parsed.origin).toString() + "?paystack_invoice=" + encodeURIComponent(invoice.id);
      }
    } catch { /* use the configured Paystack dashboard callback when Origin is unavailable */ }
  }

  const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: "Bearer " + paystackSecret, "Content-Type": "application/json" },
    body: JSON.stringify({
      email, amount: amountKobo, currency: "NGN",
      metadata: { invoice_id: invoice.id, workspace_id: profile.workspace_id, invoice_number: invoice.invoice_number, amount_kobo: amountKobo },
      ...(callbackUrl ? { callback_url: callbackUrl } : {}),
    }),
  });
  const result = await paystackResponse.json();
  if (!paystackResponse.ok || !result.status || !result.data?.authorization_url || !result.data?.reference) {
    return json({ error: result.message || "Paystack could not initialize this transaction." }, 502);
  }
  return json({ authorization_url: result.data.authorization_url, reference: result.data.reference });
});
