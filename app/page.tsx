"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  LayoutDashboard, Users, KanbanSquare, CheckSquare, ChartNoAxesCombined,
  Plus, LogOut, X, CircleDollarSign, LoaderCircle, RefreshCw, UserPlus, ShieldCheck
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase";

type Tab = "Overview" | "Customers" | "Pipeline" | "Tasks" | "Reports" | "Staff";
type Profile = { id: string; workspace_id: string; full_name: string; role: string; is_active: boolean };
type StaffMember = { id: string; full_name: string; role: string; is_active: boolean; created_at: string };
type StaffInvitation = { id: string; email: string; role: string; invited_user_id: string | null; created_at: string; expires_at: string };
type Customer = { id: string; name: string; company: string; email: string | null; status: "active" | "prospect" | "inactive"; lifetime_value: number };
type Lead = { id: string; contact_name: string; company: string; value: number; stage: "new" | "qualified" | "proposal" | "negotiation" | "won" | "lost" };
type Task = { id: string; title: string; due_at: string | null; status: "open" | "in_progress" | "done" };
type AuthMode = "signin" | "signup";
const money = (n: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(Number(n || 0));
const stages: Lead["stage"][] = ["new", "qualified", "proposal", "negotiation", "won", "lost"];
const nice = (s: string) => s.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());

export default function Home() {
  const supabase = getSupabaseClient();
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitation[]>([]);
  const [inviteForm, setInviteForm] = useState({ name: "", email: "", role: "sales_agent" });
  const [tab, setTab] = useState<Tab>("Overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [authMode, setAuthMode] = useState<AuthMode>("signin");
  const [authForm, setAuthForm] = useState({ name: "", workspace: "", email: "", password: "" });
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<"customer" | "lead" | "task" | "invite" | null>(null);
  const [form, setForm] = useState({ name: "", company: "", email: "", value: "", title: "", due: "" });

  const loadWorkspace = useCallback(async (userId: string) => {
    if (!supabase) return;
    setLoading(true); setError("");
    const { data: p, error: profileError } = await supabase.from("profiles").select("id,workspace_id,full_name,role,is_active").eq("id", userId).single();
    if (profileError || !p?.workspace_id) {
      setError("Your account is signed in, but its workspace profile was not found. Contact your workspace administrator.");
      setProfile(null); setLoading(false); return;
    }
    setProfile(p as Profile);
    const [c, l, t, team, invites] = await Promise.all([
      supabase.from("customers").select("id,name,company,email,status,lifetime_value").order("created_at", { ascending: false }),
      supabase.from("leads").select("id,contact_name,company,value,stage").order("created_at", { ascending: false }),
      supabase.from("tasks").select("id,title,due_at,status").order("created_at", { ascending: false }),
      supabase.from("profiles").select("id,full_name,role,is_active,created_at").eq("workspace_id", p.workspace_id).order("created_at", { ascending: true }),
      ["admin", "super_admin"].includes(p.role)
        ? supabase.from("workspace_invitations").select("id,email,role,invited_user_id,created_at,expires_at").eq("workspace_id", p.workspace_id).order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null })
    ]);
    const dataError = c.error || l.error || t.error || team.error || invites.error;
    if (dataError) setError(dataError.message);
    setCustomers((c.data || []) as Customer[]);
    setLeads((l.data || []) as Lead[]);
    setTasks((t.data || []) as Task[]);
    setStaff((team.data || []) as StaffMember[]);
    setInvitations((invites.data || []) as StaffInvitation[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      const next = data.user;
      setUser(next ? { id: next.id, email: next.email } : null);
      if (!next) setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user;
      setUser(next ? { id: next.id, email: next.email } : null);
      if (!next) { setProfile(null); setCustomers([]); setLeads([]); setTasks([]); setLoading(false); }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [supabase]);

  useEffect(() => {
    if (user?.id) void loadWorkspace(user.id);
  }, [user?.id, loadWorkspace]);

  const filtered = useMemo(() => customers.filter(c => (c.name + " " + c.company + " " + (c.email || "")).toLowerCase().includes(query.toLowerCase())), [customers, query]);
  const pipelineValue = leads.filter(l => !["won", "lost"].includes(l.stage)).reduce((sum, l) => sum + Number(l.value), 0);

  async function authenticate(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setSaving(true); setError(""); setNotice("");
    if (authMode === "signup") {
      const { data, error: authError } = await supabase.auth.signUp({
        email: authForm.email, password: authForm.password,
        options: { data: { full_name: authForm.name, workspace_name: authForm.workspace || (authForm.name + "'s workspace") } }
      });
      if (authError) setError(authError.message);
      else if (data.session) setNotice("Your workspace is ready. Loading your CRM…");
      else setNotice("Check your email to confirm your account, then sign in.");
    } else {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: authForm.email, password: authForm.password });
      if (authError) setError(authError.message);
    }
    setSaving(false);
  }

  async function signOut() { if (supabase) await supabase.auth.signOut(); }

  async function sendInvite(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !user) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: inviteError } = await supabase.functions.invoke("invite-staff", {
      body: { email: inviteForm.email.trim(), full_name: inviteForm.name.trim(), role: inviteForm.role }
    });
    if (inviteError) setError(inviteError.message);
    else if (data?.error) setError(data.error);
    else {
      setNotice(data?.message || "Invitation sent.");
      setModal(null);
      setInviteForm({ name: "", email: "", role: "sales_agent" });
      await loadWorkspace(user.id);
    }
    setSaving(false);
  }

  async function changeStaffRole(memberId: string, role: string) {
    if (!supabase || !user) return;
    setError("");
    const { data, error: roleError } = await supabase.functions.invoke("manage-staff", {
      body: { action: "change_role", member_id: memberId, role }
    });
    if (roleError) setError(roleError.message);
    else if (data?.error) setError(data.error);
    else await loadWorkspace(user.id);
  }

  async function setStaffActive(memberId: string, active: boolean) {
    if (!supabase || !user) return;
    setError("");
    const { data, error: activeError } = await supabase.functions.invoke("manage-staff", {
      body: { action: "set_active", member_id: memberId, active }
    });
    if (activeError) setError(activeError.message);
    else if (data?.error) setError(data.error);
    else await loadWorkspace(user.id);
  }

  async function saveRecord(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !profile || !user) return;
    setSaving(true); setError("");
    let result: { error: { message: string } | null };
    if (modal === "customer") {
      result = await supabase.from("customers").insert({ workspace_id: profile.workspace_id, owner_id: user.id, name: form.name.trim(), company: form.company.trim(), email: form.email.trim() || null, lifetime_value: Number(form.value) || 0, status: "prospect" });
    } else if (modal === "lead") {
      result = await supabase.from("leads").insert({ workspace_id: profile.workspace_id, owner_id: user.id, contact_name: form.name.trim(), company: form.company.trim(), value: Number(form.value) || 0, stage: "new" });
    } else {
      result = await supabase.from("tasks").insert({ workspace_id: profile.workspace_id, assigned_to: user.id, title: form.title.trim(), due_at: form.due ? new Date(form.due + "T12:00:00").toISOString() : null, status: "open" });
    }
    if (result.error) setError(result.error.message);
    else { setModal(null); setForm({ name: "", company: "", email: "", value: "", title: "", due: "" }); await loadWorkspace(user.id); }
    setSaving(false);
  }

  async function moveLead(id: string, stage: Lead["stage"]) {
    if (!supabase || !user) return;
    const { error: updateError } = await supabase.from("leads").update({ stage, updated_at: new Date().toISOString() }).eq("id", id);
    if (updateError) setError(updateError.message); else await loadWorkspace(user.id);
  }
  async function toggleTask(task: Task) {
    if (!supabase || !user) return;
    const { error: updateError } = await supabase.from("tasks").update({ status: task.status === "done" ? "open" : "done" }).eq("id", task.id);
    if (updateError) setError(updateError.message); else await loadWorkspace(user.id);
  }

  if (!supabase) return <main className="auth-shell"><section className="auth-card"><div className="brand auth-brand">nexa<span>crm.</span></div><h1>Connect your Supabase project</h1><p>Add the project URL and publishable key to your local <code>.env.local</code> file, then restart the app.</p><pre>NEXT_PUBLIC_SUPABASE_URL=https://eityouqodufhqccwtgxc.supabase.co{"\n"}NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_publishable_key</pre></section></main>;

  if (!user) return <main className="auth-shell"><section className="auth-card">
    <div className="brand auth-brand">nexa<span>crm.</span></div><div className="eyebrow">YOUR BUSINESS, IN ONE PLACE</div>
    <h1>{authMode === "signin" ? "Welcome back" : "Create your workspace"}</h1>
    <p className="auth-sub">{authMode === "signin" ? "Sign in to continue to your NexaCRM workspace." : "Set up your company workspace and invite your team later."}</p>
    <form onSubmit={authenticate} className="auth-form">
      {authMode === "signup" && <><label>Your full name<input required value={authForm.name} onChange={e => setAuthForm({ ...authForm, name: e.target.value })} autoComplete="name" placeholder="e.g. Ada Okafor"/></label><label>Workspace name<input value={authForm.workspace} onChange={e => setAuthForm({ ...authForm, workspace: e.target.value })} placeholder="Your company name"/></label></>}
      <label>Email address<input required type="email" value={authForm.email} onChange={e => setAuthForm({ ...authForm, email: e.target.value })} autoComplete="email" placeholder="you@company.com"/></label>
      <label>Password<input required minLength={8} type="password" value={authForm.password} onChange={e => setAuthForm({ ...authForm, password: e.target.value })} autoComplete={authMode === "signin" ? "current-password" : "new-password"} placeholder="At least 8 characters"/></label>
      {error && <div className="alert error">{error}</div>}{notice && <div className="alert">{notice}</div>}
      <button className="btn auth-submit" disabled={saving}>{saving ? "Please wait…" : authMode === "signin" ? "Sign in" : "Create account"}</button>
    </form>
    <div className="auth-switch">{authMode === "signin" ? "New to NexaCRM?" : "Already have an account?"} <button onClick={() => { setAuthMode(authMode === "signin" ? "signup" : "signin"); setError(""); setNotice(""); }}> {authMode === "signin" ? "Create an account" : "Sign in"}</button></div>
    <div className="secure-note">Secure sign-in powered by Supabase Auth</div>
  </section></main>;

  const nav: { name: Tab; icon: typeof LayoutDashboard }[] = [
    { name: "Overview", icon: LayoutDashboard }, { name: "Customers", icon: Users },
    { name: "Pipeline", icon: KanbanSquare }, { name: "Tasks", icon: CheckSquare },
    { name: "Reports", icon: ChartNoAxesCombined },
    ...(profile && ["admin", "super_admin"].includes(profile.role) ? [{ name: "Staff" as Tab, icon: ShieldCheck }] : [])
  ];

  return <div className="shell">
    <aside className="sidebar"><div className="brand">nexa<span>crm.</span></div><div className="nav-label">Workspace</div><nav className="nav-list">{nav.map(n => <button key={n.name} className={"nav-item " + (tab === n.name ? "active" : "")} onClick={() => { setTab(n.name); setQuery(""); }}><n.icon size={17}/>{n.name}</button>)}</nav><div className="side-bottom"><div className="nav-item"><div className="avatar">{(profile?.full_name || user.email || "U").slice(0, 1).toUpperCase()}</div><div>{profile?.full_name || user.email}<div className="sub" style={{ color: "#9ba9c2" }}>{nice(profile?.role || "member")}</div></div></div><button className="nav-item" onClick={signOut}><LogOut size={16}/>Sign out</button></div></aside>
    <main className="main"><header className="topbar"><div><div className="eyebrow">{profile?.full_name ? "Workspace / " + tab : tab}</div><h1>{tab === "Overview" ? "Your business at a glance" : tab}</h1></div><div className="user"><button className="btn secondary" onClick={() => user && loadWorkspace(user.id)} aria-label="Refresh data"><RefreshCw size={15}/></button><div className="avatar">{(profile?.full_name || user.email || "U").slice(0, 1).toUpperCase()}</div><span>{profile?.full_name || user.email}</span></div></header>
      {error && <div className="alert error" style={{ marginBottom: 16 }}>{error}</div>}{notice && <div className="alert" style={{ marginBottom: 16 }}>{notice}</div>}
      {loading ? <div className="loading"><LoaderCircle className="spin"/> Loading your workspace…</div> : <>
      {tab === "Overview" && <><div className="eyebrow">Live records from your shared workspace.</div><section className="stats">
        <Stat icon={<Users size={17}/>} label="Total customers" value={String(customers.length)} foot="Saved in this workspace"/>
        <Stat icon={<CircleDollarSign size={17}/>} label="Pipeline value" value={money(pipelineValue)} foot="Open opportunities"/>
        <Stat icon={<CheckSquare size={17}/>} label="Open tasks" value={String(tasks.filter(t => t.status !== "done").length)} foot="Tasks to complete"/>
        <Stat icon={<ChartNoAxesCombined size={17}/>} label="Active leads" value={String(leads.filter(l => !["won", "lost"].includes(l.stage)).length)} foot="Open sales opportunities"/>
      </section><div className="content-grid"><section className="card"><h2 className="section-title">Recent customers</h2><CustomerTable customers={customers.slice(0, 5)}/><button className="btn secondary" style={{ marginTop: 14 }} onClick={() => setTab("Customers")}>View customers</button></section><section className="card"><h2 className="section-title">Tasks & reminders</h2><TaskList tasks={tasks.slice(0, 5)} toggle={toggleTask}/><button className="btn secondary" style={{ marginTop: 14 }} onClick={() => setTab("Tasks")}>View tasks</button></section></div></>}
      {tab === "Customers" && <><div className="toolbar"><input className="search" style={{ flex: 1 }} placeholder="Search customers…" value={query} onChange={e => setQuery(e.target.value)}/><button className="btn" onClick={() => setModal("customer")}><Plus size={15}/> Add customer</button></div><div className="page-card"><CustomerTable customers={filtered}/></div></>}
      {tab === "Pipeline" && <><div className="toolbar"><div className="eyebrow">Move deals through your sales stages.</div><button className="btn" style={{ marginLeft: "auto" }} onClick={() => setModal("lead")}><Plus size={15}/> Add lead</button></div><div className="pipeline">{stages.map(stage => <div className="stage" key={stage}><div className="stage-head">{nice(stage)}<span>{leads.filter(l => l.stage === stage).length}</span></div>{leads.filter(l => l.stage === stage).map(l => <div className="lead" key={l.id}><strong>{l.contact_name}</strong><small>{l.company}</small><p style={{ fontWeight: 700, margin: "10px 0" }}>{money(l.value)}</p><select aria-label={"Move " + l.contact_name} value={l.stage} onChange={e => moveLead(l.id, e.target.value as Lead["stage"])}>{stages.map(s => <option key={s} value={s}>{nice(s)}</option>)}</select></div>)}</div>)}</div></>}
      {tab === "Tasks" && <><div className="toolbar"><div className="eyebrow">Shared follow-ups for your team.</div><button className="btn" style={{ marginLeft: "auto" }} onClick={() => setModal("task")}><Plus size={15}/> Add task</button></div><div className="page-card"><TaskList tasks={tasks} toggle={toggleTask}/></div></>}
      {tab === "Staff" && <><div className="toolbar"><div className="eyebrow">Manage workspace access and staff roles.</div><button className="btn" style={{ marginLeft: "auto" }} onClick={() => { setError(""); setNotice(""); setModal("invite"); }}><UserPlus size={15}/> Invite staff</button></div>
        <div className="page-card"><h2 className="section-title">Team members ({staff.length})</h2><div className="table-wrap"><table><thead><tr><th>Team member</th><th>Role</th><th>Access</th><th>Joined</th><th>Action</th></tr></thead><tbody>
          {staff.map(member => <tr key={member.id}><td><div className="person">{member.full_name || "Team member"}</div><div className="sub">{member.id === user.id ? "You" : member.id.slice(0, 8)}</div></td>
            <td>{member.role === "super_admin" || member.id === user.id ? nice(member.role) : <select aria-label={"Role for " + member.full_name} value={member.role} onChange={e => changeStaffRole(member.id, e.target.value)}><option value="sales_manager">Sales Manager</option><option value="sales_agent">Sales Agent</option><option value="accountant">Accountant</option><option value="support_agent">Support Agent</option>{member.role === "admin" && profile?.role !== "super_admin" && <option value="admin" disabled>Admin</option>}{profile?.role === "super_admin" && <option value="admin">Admin</option>}</select>}</td>
            <td><span className={"pill " + (member.is_active ? "green" : "gray")}>{member.is_active ? "Active" : "Inactive"}</span></td>
            <td>{new Date(member.created_at).toLocaleDateString()}</td>
            <td>{member.id === user.id || member.role === "super_admin" ? "—" : <button className="btn secondary" onClick={() => setStaffActive(member.id, !member.is_active)}>{member.is_active ? "Deactivate" : "Reactivate"}</button>}</td>
          </tr>)}
        </tbody></table>{!staff.length && <div className="empty">No team members found.</div>}</div></div>
        <div className="page-card" style={{ marginTop: 16 }}><h2 className="section-title">Invitations</h2><div className="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Sent</th><th>Expires</th></tr></thead><tbody>
          {invitations.map(invite => <tr key={invite.id}><td>{invite.email}</td><td>{nice(invite.role)}</td><td><span className="pill orange">{invite.invited_user_id ? "Invite sent" : "Pending"}</span></td><td>{new Date(invite.created_at).toLocaleDateString()}</td><td>{new Date(invite.expires_at).toLocaleDateString()}</td></tr>)}
        </tbody></table>{!invitations.length && <div className="empty">No invitations yet. Invite a teammate to get started.</div>}</div></div>
      </>}
      {tab === "Reports" && <><section className="stats"><Stat label="Customer records" value={String(customers.length)} foot="All saved customers"/><Stat label="Customer value" value={money(customers.reduce((s, c) => s + Number(c.lifetime_value), 0))} foot="Recorded lifetime value"/><Stat label="Pipeline value" value={money(pipelineValue)} foot="Open opportunities"/><Stat label="Tasks completed" value={String(tasks.filter(t => t.status === "done").length)} foot={"Of " + tasks.length + " tasks"}/></section><div className="content-grid"><section className="card"><h2 className="section-title">Pipeline by stage</h2>{stages.map(s => <div key={s} style={{ marginBottom: 15 }}><div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span>{nice(s)}</span><b>{leads.filter(l => l.stage === s).length} leads</b></div><div className="bar"><span style={{ width: (leads.length ? leads.filter(l => l.stage === s).length / leads.length * 100 : 0) + "%" }}/></div></div>)}</section><section className="card"><h2 className="section-title">Customer status</h2>{(["active", "prospect", "inactive"] as const).map(s => <div className="activity" key={s}><div className="dot"/><div style={{ flex: 1 }}>{nice(s)}<small>{customers.filter(c => c.status === s).length} customers</small></div><b>{customers.length ? Math.round(customers.filter(c => c.status === s).length / customers.length * 100) : 0}%</b></div>)}</section></div></>}
      </>}
    </main>
    {modal && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setModal(null); }}><form className="modal" onSubmit={modal === "invite" ? sendInvite : saveRecord}><div className="modal-head"><h2>{modal === "customer" ? "Add customer" : modal === "lead" ? "Add sales lead" : modal === "invite" ? "Invite a teammate" : "Create task"}</h2><button type="button" className="close" onClick={() => setModal(null)}><X/></button></div>
      {modal === "invite" ? <><div className="field"><label>Full name</label><input value={inviteForm.name} onChange={e => setInviteForm({ ...inviteForm, name: e.target.value })} placeholder="Teammate name"/></div><div className="field"><label>Email address</label><input required type="email" value={inviteForm.email} onChange={e => setInviteForm({ ...inviteForm, email: e.target.value })} placeholder="name@company.com"/></div><div className="field"><label>Staff role</label><select value={inviteForm.role} onChange={e => setInviteForm({ ...inviteForm, role: e.target.value })}><option value="sales_agent">Sales Agent</option><option value="sales_manager">Sales Manager</option><option value="accountant">Accountant</option><option value="support_agent">Support Agent</option>{profile?.role === "super_admin" && <option value="admin">Admin</option>}</select></div><p className="sub" style={{ fontSize: 11, lineHeight: 1.6 }}>The invitation email lets your teammate finish setting up their account. They will join this workspace with the role selected above.</p></> : modal === "task" ? <><div className="field"><label>Task title</label><input required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="What needs to be done?"/></div><div className="field"><label>Due date</label><input type="date" value={form.due} onChange={e => setForm({ ...form, due: e.target.value })}/></div></> : <><div className="form-row"><div className="field"><label>Contact name</label><input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Full name"/></div><div className="field"><label>Company</label><input value={form.company} onChange={e => setForm({ ...form, company: e.target.value })} placeholder="Company name"/></div></div>{modal === "customer" && <div className="field"><label>Email address</label><input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="name@company.com"/></div>}<div className="field"><label>{modal === "lead" ? "Deal value (₦)" : "Customer value (₦)"}</label><input type="number" min="0" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} placeholder="0"/></div></>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}><button type="button" className="btn secondary" onClick={() => setModal(null)}>Cancel</button><button className="btn" disabled={saving}>{saving ? (modal === "invite" ? "Sending…" : "Saving…") : modal === "invite" ? "Send invitation" : "Save"}</button></div></form></div>}
  </div>;
}

function Stat({ icon, label, value, foot }: { icon?: React.ReactNode; label: string; value: string; foot: string }) {
  return <div className="card"><div className="stat-head"><span>{label}</span><span style={{ color: "#5680ed" }}>{icon}</span></div><div className="stat-value">{value}</div><div className="stat-foot">{foot}</div></div>;
}
function CustomerTable({ customers }: { customers: Customer[] }) {
  return <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Company</th><th>Status</th><th>Value</th></tr></thead><tbody>{customers.map(c => <tr key={c.id}><td><div className="person">{c.name}</div><div className="sub">{c.email || "—"}</div></td><td>{c.company || "—"}</td><td><span className={"pill " + (c.status === "active" ? "green" : c.status === "inactive" ? "gray" : "orange")}>{nice(c.status)}</span></td><td>{money(c.lifetime_value)}</td></tr>)}</tbody></table>{!customers.length && <div className="empty">No customers yet. Add your first customer to begin.</div>}</div>;
}
function TaskList({ tasks, toggle }: { tasks: Task[]; toggle: (task: Task) => void }) {
  return <div>{tasks.map(t => <div className={"task " + (t.status === "done" ? "done" : "")} key={t.id}><label><input type="checkbox" checked={t.status === "done"} onChange={() => toggle(t)}/><span>{t.title}</span></label><small style={{ color: "#8995a9" }}>{t.due_at ? new Date(t.due_at).toLocaleDateString() : "No due date"}</small></div>)}{!tasks.length && <div className="empty">No tasks yet. Add a task to get started.</div>}</div>;
}
