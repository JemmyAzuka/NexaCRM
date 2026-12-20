import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const roles = ["sales_manager", "sales_agent", "accountant", "support_agent", "admin"];
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!token || !url || !key) return respond({ error: "Authentication or server configuration is missing." }, 401);
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return respond({ error: "Your session is invalid. Sign in again." }, 401);
  const { data: caller } = await db.from("profiles").select("id,workspace_id,role,is_active").eq("id", auth.user.id).maybeSingle();
  if (!caller?.workspace_id || !caller.is_active || !["admin","super_admin"].includes(caller.role)) return respond({ error: "Only active workspace administrators can manage staff." }, 403);
  const { data: workspaceState } = await db.from("workspaces").select("status").eq("id", caller.workspace_id).maybeSingle();
  if (workspaceState?.status !== "active") return respond({ error: "This workspace is suspended. Contact NexaCRM support to restore access." }, 403);
  let body: { action?: string; member_id?: string; role?: string; active?: boolean };
  try { body = await req.json(); } catch { return respond({ error: "Invalid request." }, 400); }
  const memberId = body.member_id || "";
  if (!/^[0-9a-f-]{36}$/i.test(memberId) || memberId === auth.user.id) return respond({ error: "Select another valid staff member." }, 400);
  const { data: target } = await db.from("profiles").select("id,role").eq("id", memberId).eq("workspace_id", caller.workspace_id).maybeSingle();
  if (!target) return respond({ error: "Staff member not found in this workspace." }, 404);
  if (target.role === "super_admin") return respond({ error: "Super Admin access cannot be changed here." }, 403);
  if (body.action === "change_role") {
    const role = body.role || "";
    if (!roles.includes(role)) return respond({ error: "Choose a valid staff role." }, 400);
    if (role === "admin" && caller.role !== "super_admin") return respond({ error: "Only a Super Admin can assign the Admin role." }, 403);
    const { error } = await db.from("profiles").update({ role }).eq("id", memberId).eq("workspace_id", caller.workspace_id);
    if (error) return respond({ error: error.message }, 400);
    return respond({ ok: true, message: "Staff role updated." });
  }
  if (body.action === "set_active") {
    if (typeof body.active !== "boolean") return respond({ error: "Choose an access state." }, 400);
    const { error } = await db.from("profiles").update({ is_active: body.active }).eq("id", memberId).eq("workspace_id", caller.workspace_id);
    if (error) return respond({ error: error.message }, 400);
    return respond({ ok: true, message: body.active ? "Staff access restored." : "Staff access deactivated." });
  }
  return respond({ error: "Unknown staff action." }, 400);
});