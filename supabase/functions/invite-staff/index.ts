import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const allowedRoles = ["sales_manager", "sales_agent", "accountant", "support_agent", "admin"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to invite staff." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Staff invitations are not configured on the server." }, 500);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  const caller = authData.user;
  if (authError || !caller) return json({ error: "Your session is invalid. Sign in again." }, 401);

  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("id,workspace_id,role,is_active").eq("id", caller.id).maybeSingle();
  if (profileError || !profile?.workspace_id || !profile.is_active ||
      !["admin", "super_admin"].includes(profile.role)) {
    return json({ error: "Only active workspace administrators can invite staff." }, 403);
  }
  const { data: workspaceState } = await admin.from("workspaces").select("status").eq("id", profile.workspace_id).maybeSingle();
  if (workspaceState?.status !== "active") return json({ error: "This workspace is suspended. Contact NexaCRM support to restore access." }, 403);

  let body: { email?: string; full_name?: string; role?: string };
  try { body = await req.json(); } catch { return json({ error: "Provide a valid invitation request." }, 400); }
  const email = (body.email || "").trim().toLowerCase();
  const fullName = (body.full_name || "").trim().slice(0, 120);
  const role = body.role || "sales_agent";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ error: "Enter a valid email address." }, 400);
  }
  if (!allowedRoles.includes(role)) return json({ error: "Choose a valid staff role." }, 400);
  if (role === "admin" && profile.role !== "super_admin") {
    return json({ error: "Only a Super Admin can invite another Admin." }, 403);
  }

  const { data: invitation, error: insertError } = await admin.from("workspace_invitations")
    .insert({ workspace_id: profile.workspace_id, email, role, invited_by: caller.id })
    .select("id").single();
  if (insertError || !invitation) {
    const message = insertError?.code === "23505"
      ? "An invitation for this email is already pending in your workspace."
      : insertError?.message || "Could not create the invitation.";
    return json({ error: message }, 400);
  }

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName || email.split("@")[0] },
  });
  if (inviteError || !invited.user) {
    await admin.from("workspace_invitations").delete().eq("id", invitation.id);
    return json({ error: inviteError?.message || "Supabase could not send the invitation email." }, 400);
  }
  return json({ ok: true, message: "Invitation email sent.", invitation_id: invitation.id });
});
