import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
  let serviceKey = "";
  if (secretKeysRaw) {
    try { serviceKey = JSON.parse(secretKeysRaw).default || ""; } catch { serviceKey = ""; }
  }
  if (!serviceKey) serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const allowlist = (Deno.env.get("NEXACRM_PLATFORM_ADMIN_EMAILS") || "")
    .split(",").map(email => email.trim().toLowerCase()).filter(Boolean);
  if (!supabaseUrl || !serviceKey) return json({ error: "Platform service is not configured" }, 503);
  if (!allowlist.length) return json({ error: "Platform administration is not enabled yet" }, 403);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user?.email) return json({ error: "Invalid or expired session" }, 401);
  if (!allowlist.includes(user.email.toLowerCase())) return json({ error: "Platform administrator access required" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  if (body.action === "status") return json({ is_platform_admin: true, email: user.email });
  if (body.action === "list_workspaces") {
    const [{ data: workspaces, error: workspaceError }, { data: plans, error: planError }, { data: audit, error: auditError }] = await Promise.all([
      admin.from("workspaces").select("id,name,currency,status,suspended_at,suspension_reason,created_at,profiles(id,full_name,role,is_active),workspace_subscriptions(plan_id,status,billing_interval,current_period_end,stripe_subscription_id,billing_plans(name,code))").order("created_at", { ascending: false }).limit(200),
      admin.from("billing_plans").select("id,code,name,description,currency,monthly_amount_minor,yearly_amount_minor,stripe_monthly_price_id,stripe_yearly_price_id,max_staff,max_customers,max_leads,monthly_message_limit,max_automations,is_free,is_public,is_active,sort_order").order("sort_order"),
      admin.from("platform_admin_audit_log").select("id,actor_user_id,action,target_type,target_id,details,created_at").order("created_at", { ascending: false }).limit(25),
    ]);
    if (workspaceError || planError || auditError) return json({ error: "Could not load platform data", detail: workspaceError?.message || planError?.message || auditError?.message }, 500);
    return json({ workspaces: workspaces || [], plans: plans || [], audit: audit || [] });
  }
  if (body.action === "update_plan") {
    const planId = String(body.plan_id || "");
    const allowed = ["description","currency","monthly_amount_minor","yearly_amount_minor","stripe_monthly_price_id","stripe_yearly_price_id","max_staff","max_customers","max_leads","monthly_message_limit","max_automations","is_public","is_active","sort_order"];
    const patch: Record<string, unknown> = {};
    for (const key of allowed) if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
    if (!planId || !Object.keys(patch).length) return json({ error: "Plan and at least one editable field are required" }, 400);
    for (const key of ["max_staff","max_customers","max_leads","monthly_message_limit","max_automations","sort_order"]) {
      if (key in patch && (!Number.isInteger(patch[key]) || Number(patch[key]) < 0)) return json({ error: key + " must be a non-negative integer" }, 400);
    }
    for (const key of ["monthly_amount_minor","yearly_amount_minor"]) {
      if (key in patch && patch[key] !== null && (!Number.isInteger(patch[key]) || Number(patch[key]) < 0)) return json({ error: key + " must be a non-negative integer or null" }, 400);
    }
    if ("currency" in patch && (typeof patch.currency !== "string" || !/^[A-Z]{3}$/.test(patch.currency))) return json({ error: "Currency must be a 3-letter uppercase code" }, 400);
    if ("description" in patch && (typeof patch.description !== "string" || patch.description.length > 500)) return json({ error: "Description must be 500 characters or fewer" }, 400);
    if ("stripe_monthly_price_id" in patch && patch.stripe_monthly_price_id !== null && (typeof patch.stripe_monthly_price_id !== "string" || !/^price_[A-Za-z0-9]+$/.test(patch.stripe_monthly_price_id))) return json({ error: "Invalid monthly Stripe Price ID" }, 400);
    if ("stripe_yearly_price_id" in patch && patch.stripe_yearly_price_id !== null && (typeof patch.stripe_yearly_price_id !== "string" || !/^price_[A-Za-z0-9]+$/.test(patch.stripe_yearly_price_id))) return json({ error: "Invalid yearly Stripe Price ID" }, 400);
    const { data: before, error: beforeError } = await admin.from("billing_plans").select("*").eq("id", planId).single();
    if (beforeError || !before) return json({ error: "Plan not found" }, 404);
    const { data: updated, error } = await admin.from("billing_plans").update(patch).eq("id", planId).select("*").single();
    if (error) return json({ error: "Plan update failed", detail: error.message }, 500);
    const { error: auditError } = await admin.from("platform_admin_audit_log").insert({
      actor_user_id: user.id, action: "billing_plan.updated", target_type: "billing_plan", target_id: planId,
      details: { changed_fields: Object.keys(patch), before: Object.fromEntries(Object.keys(patch).map(key => [key, before[key]])), after: patch },
    });
    if (auditError) return json({ error: "Plan updated but audit logging failed. Contact support.", detail: auditError.message }, 500);
    return json({ plan: updated });
  }
  if (body.action === "update_workspace") {
    const workspaceId = String(body.workspace_id || "");
    const workspaceStatus = body.workspace_status === undefined ? null : String(body.workspace_status);
    const suspensionReason = body.suspension_reason === undefined ? null : String(body.suspension_reason);
    const planId = body.plan_id === undefined || body.plan_id === null || body.plan_id === "" ? null : String(body.plan_id);
    const subscriptionStatus = body.subscription_status === undefined || body.subscription_status === null || body.subscription_status === "" ? null : String(body.subscription_status);
    if (!workspaceId || (!workspaceStatus && !planId && !subscriptionStatus)) return json({ error: "Workspace and at least one change are required" }, 400);
    if (workspaceStatus && !["active", "suspended"].includes(workspaceStatus)) return json({ error: "Invalid workspace status" }, 400);
    if (suspensionReason && suspensionReason.length > 500) return json({ error: "Suspension reason must be 500 characters or fewer" }, 400);
    if (planId && !/^[0-9a-f-]{36}$/i.test(planId)) return json({ error: "Invalid plan selection" }, 400);
    if (subscriptionStatus && !["active", "trialing"].includes(subscriptionStatus)) return json({ error: "Manual status must be active or trialing" }, 400);
    const { data: result, error } = await admin.rpc("platform_admin_update_workspace", {
      target_workspace_id: workspaceId,
      actor_user_id: user.id,
      new_workspace_status: workspaceStatus,
      new_suspension_reason: suspensionReason,
      new_plan_id: planId,
      new_subscription_status: subscriptionStatus
    });
    if (error) return json({ error: error.message || "Workspace update failed" }, 400);
    return json(result);
  }
  return json({ error: "Unsupported action" }, 400);
});
