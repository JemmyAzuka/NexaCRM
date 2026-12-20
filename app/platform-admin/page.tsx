"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getSupabaseClient } from "@/lib/supabase";
import { ArrowLeft, Building2, RefreshCw, Save, ShieldCheck, LoaderCircle } from "lucide-react";

type Plan = {
  id: string; code: string; name: string; description: string; currency: string;
  monthly_amount_minor: number | null; yearly_amount_minor: number | null;
  stripe_monthly_price_id: string | null; stripe_yearly_price_id: string | null;
  max_staff: number; max_customers: number; max_leads: number; monthly_message_limit: number;
  max_automations: number; is_free: boolean; is_public: boolean; is_active: boolean; sort_order: number;
};
type Workspace = {
  id: string; name: string; currency: string; status: "active" | "suspended"; suspended_at: string | null; suspension_reason: string | null; created_at: string;
  profiles: { id: string; full_name: string; role: string; is_active: boolean }[];
  workspace_subscriptions: { plan_id: string; status: string; billing_interval: string | null; current_period_end: string | null; stripe_subscription_id: string | null; billing_plans: { name: string; code: string } | null }[];
};
type Audit = { id: string; actor_user_id: string; action: string; target_type: string | null; target_id: string | null; details: Record<string, unknown>; created_at: string };

export default function PlatformAdminPage() {
  const supabase = getSupabaseClient();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [workspaceEdits, setWorkspaceEdits] = useState<Record<string, { plan_id: string; suspension_reason: string }>>({});

  const load = useCallback(async () => {
    if (!supabase) { setLoading(false); setError("Supabase is not configured."); return; }
    setLoading(true); setError("");
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData.session;
    if (!session) { setAuthorized(false); setLoading(false); setError("Sign in to NexaCRM first, then open Platform Admin."); return; }
    const { data, error: invokeError } = await supabase.functions.invoke("platform-admin", { body: { action: "list_workspaces" } });
    if (invokeError || data?.error) {
      setAuthorized(false); setLoading(false);
      setError(data?.error || invokeError?.message || "Platform admin access could not be verified.");
      return;
    }
    setAuthorized(true);
    setPlans((data.plans || []) as Plan[]);
    setWorkspaces((data.workspaces || []) as Workspace[]);
    setAudit((data.audit || []) as Audit[]);
    setWorkspaceEdits(Object.fromEntries(((data.workspaces || []) as Workspace[]).map(w => [w.id, { plan_id: w.workspace_subscriptions[0]?.plan_id || "", suspension_reason: w.suspension_reason || "" }])));
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function savePlan(plan: Plan) {
    if (!supabase) return;
    setSaving(plan.id); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("platform-admin", {
      body: {
        action: "update_plan", plan_id: plan.id, description: plan.description, currency: plan.currency,
        monthly_amount_minor: plan.monthly_amount_minor, yearly_amount_minor: plan.yearly_amount_minor,
        stripe_monthly_price_id: plan.stripe_monthly_price_id, stripe_yearly_price_id: plan.stripe_yearly_price_id,
        max_staff: plan.max_staff, max_customers: plan.max_customers, max_leads: plan.max_leads,
        monthly_message_limit: plan.monthly_message_limit, max_automations: plan.max_automations,
        is_public: plan.is_public, is_active: plan.is_active, sort_order: plan.sort_order
      }
    });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Plan update failed.");
    else { setNotice(plan.name + " plan saved."); await load(); }
    setSaving("");
  }

  async function updateWorkspace(workspace: Workspace, changes: { workspace_status?: "active" | "suspended"; suspension_reason?: string; plan_id?: string }) {
    if (!supabase) return;
    setSaving(workspace.id); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("platform-admin", {
      body: { action: "update_workspace", workspace_id: workspace.id, ...changes, ...(changes.plan_id ? { subscription_status: "active" } : {}) }
    });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Workspace update failed.");
    else { setNotice(workspace.name + " updated."); await load(); }
    setSaving("");
  }

  function updatePlan(id: string, key: keyof Plan, value: string | number | boolean | null) {
    setPlans(current => current.map(plan => plan.id === id ? { ...plan, [key]: value } : plan));
  }

  if (loading) return <main className="platform-shell"><div className="platform-loading"><LoaderCircle className="spin"/> Loading platform console…</div></main>;

  return <main className="platform-shell">
    <header className="platform-topbar">
      <div><Link href="/" className="platform-back"><ArrowLeft size={15}/> Back to workspace</Link><div className="platform-brand"><ShieldCheck size={22}/> NexaCRM Platform</div><p>Platform-wide administration. Workspace data remains private to each business.</p></div>
      <button className="btn secondary" onClick={() => void load()}><RefreshCw size={15}/> Refresh</button>
    </header>
    {error && <div className="alert error">{error}</div>}
    {notice && <div className="alert">{notice}</div>}
    {!authorized ? <section className="card platform-denied"><ShieldCheck size={28}/><h2>Platform access only</h2><p>This console is restricted to approved NexaCRM platform administrators. Workspace admin roles do not grant platform access.</p><p>To enable access, add the approved operator email to the <code>NEXACRM_PLATFORM_ADMIN_EMAILS</code> Edge Function secret.</p><Link href="/" className="btn">Return to NexaCRM</Link></section> : <>
      <section className="platform-summary">
        <div className="card"><span>Registered businesses</span><strong>{workspaces.length}</strong></div>
        <div className="card"><span>Available plans</span><strong>{plans.filter(p => p.is_active).length}</strong></div>
        <div className="card"><span>Paid plans configured</span><strong>{plans.filter(p => !p.is_free && p.monthly_amount_minor !== null && p.stripe_monthly_price_id).length}</strong></div>
      </section>
      <section className="card platform-section">
        <div className="platform-section-head"><div><h2>Subscription plans</h2><p>Set prices in minor currency units (for NGN, ₦1,000 = 100000 kobo). Stripe price IDs are recurring prices from the NexaCRM platform Stripe account.</p></div></div>
        <div className="platform-plan-grid">
          {plans.map(plan => <article className="platform-plan" key={plan.id}>
            <div className="platform-plan-title"><div><h3>{plan.name}</h3><small>{plan.code}</small></div><label className="platform-toggle"><input type="checkbox" checked={plan.is_active} onChange={e => updatePlan(plan.id, "is_active", e.target.checked)}/> Active</label></div>
            <label>Description<input value={plan.description || ""} onChange={e => updatePlan(plan.id, "description", e.target.value)}/></label>
            <div className="platform-form-grid">
              <label>Currency<input maxLength={3} value={plan.currency} onChange={e => updatePlan(plan.id, "currency", e.target.value.toUpperCase())}/></label>
              <label>Monthly price (minor units)<input type="number" min="0" value={plan.monthly_amount_minor ?? ""} placeholder="Not set" onChange={e => updatePlan(plan.id, "monthly_amount_minor", e.target.value === "" ? null : Number(e.target.value))}/></label>
              <label>Yearly price (minor units)<input type="number" min="0" value={plan.yearly_amount_minor ?? ""} placeholder="Not set" onChange={e => updatePlan(plan.id, "yearly_amount_minor", e.target.value === "" ? null : Number(e.target.value))}/></label>
              <label>Max staff<input type="number" min="0" value={plan.max_staff} onChange={e => updatePlan(plan.id, "max_staff", Number(e.target.value))}/></label>
              <label>Max customers<input type="number" min="0" value={plan.max_customers} onChange={e => updatePlan(plan.id, "max_customers", Number(e.target.value))}/></label>
              <label>Max leads<input type="number" min="0" value={plan.max_leads} onChange={e => updatePlan(plan.id, "max_leads", Number(e.target.value))}/></label>
              <label>Messages / month<input type="number" min="0" value={plan.monthly_message_limit} onChange={e => updatePlan(plan.id, "monthly_message_limit", Number(e.target.value))}/></label>
              <label>Max automations<input type="number" min="0" value={plan.max_automations} onChange={e => updatePlan(plan.id, "max_automations", Number(e.target.value))}/></label>
            </div>
            <label>Stripe monthly Price ID<input value={plan.stripe_monthly_price_id || ""} placeholder="price_…" onChange={e => updatePlan(plan.id, "stripe_monthly_price_id", e.target.value || null)}/></label>
            <label>Stripe yearly Price ID<input value={plan.stripe_yearly_price_id || ""} placeholder="price_…" onChange={e => updatePlan(plan.id, "stripe_yearly_price_id", e.target.value || null)}/></label>
            <div className="platform-plan-foot"><label className="platform-toggle"><input type="checkbox" checked={plan.is_public} onChange={e => updatePlan(plan.id, "is_public", e.target.checked)}/> Public</label><button className="btn" disabled={saving === plan.id} onClick={() => void savePlan(plan)}><Save size={14}/>{saving === plan.id ? "Saving…" : "Save plan"}</button></div>
          </article>)}
        </div>
      </section>
      <section className="card platform-section">
        <div className="platform-section-head"><div><h2>Registered businesses</h2><p>Latest 200 workspaces. Suspend access, restore a workspace, or grant a manual plan override. Stripe-managed subscriptions must be changed through Stripe.</p></div></div>
        <div className="platform-workspace-list">
          {workspaces.map(w => {
            const owner = w.profiles.find(p => p.role === "admin" || p.role === "super_admin") || w.profiles[0];
            const sub = w.workspace_subscriptions[0];
            const edit = workspaceEdits[w.id] || { plan_id: sub?.plan_id || "", suspension_reason: w.suspension_reason || "" };
            const stripeManaged = !!sub?.stripe_subscription_id;
            return <article className="platform-workspace" key={w.id}>
              <div className="platform-workspace-head">
                <div><strong>{w.name}</strong><div className="sub">{w.currency} · {w.id.slice(0, 8)} · {owner?.full_name || "No owner name"} · {w.profiles.filter(p => p.is_active).length} active members</div></div>
                <span className={"pill " + (w.status === "active" ? "green" : "red")}>{w.status}</span>
              </div>
              <div className="platform-workspace-controls">
                <label>Plan override<select disabled={stripeManaged} value={edit.plan_id} onChange={e => setWorkspaceEdits(current => ({ ...current, [w.id]: { ...edit, plan_id: e.target.value } }))}>
                  {plans.filter(p => p.is_active).map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
                </select></label>
                <button className="btn secondary" disabled={stripeManaged || saving === w.id || !edit.plan_id || edit.plan_id === sub?.plan_id} onClick={() => void updateWorkspace(w, { plan_id: edit.plan_id })}>{saving === w.id ? "Saving…" : "Apply plan"}</button>
                {stripeManaged && <span className="sub">Stripe subscription controls this plan.</span>}
              </div>
              {w.status === "active" ? <div className="platform-suspend-row">
                <input aria-label={"Reason for suspending " + w.name} placeholder="Reason for suspension (optional)" value={edit.suspension_reason} onChange={e => setWorkspaceEdits(current => ({ ...current, [w.id]: { ...edit, suspension_reason: e.target.value } }))}/>
                <button className="btn danger" disabled={saving === w.id} onClick={() => void updateWorkspace(w, { workspace_status: "suspended", suspension_reason: edit.suspension_reason })}>Suspend workspace</button>
              </div> : <div className="platform-suspend-row">
                <div className="sub">Suspended {w.suspended_at ? new Date(w.suspended_at).toLocaleString() : ""}{w.suspension_reason ? " · " + w.suspension_reason : ""}</div>
                <button className="btn" disabled={saving === w.id} onClick={() => void updateWorkspace(w, { workspace_status: "active" })}>Restore workspace</button>
              </div>}
              <div className="sub">Subscription: {sub?.billing_plans?.name || "Free"} · {sub?.status || "active"} · Created {new Date(w.created_at).toLocaleDateString()}</div>
            </article>;
          })}
          {!workspaces.length && <div className="empty">No business workspaces registered yet.</div>}
        </div>
      </section>
      <section className="card platform-section"><h2>Recent platform actions</h2><div className="table-wrap"><table><thead><tr><th>Action</th><th>Target</th><th>When</th></tr></thead><tbody>{audit.map(row => <tr key={row.id}><td>{row.action}</td><td>{row.target_type || "—"} · {row.target_id || "—"}</td><td>{new Date(row.created_at).toLocaleString()}</td></tr>)}</tbody></table>{!audit.length && <div className="empty">No platform actions recorded yet.</div>}</div></section>
    </>}
  </main>;
}
