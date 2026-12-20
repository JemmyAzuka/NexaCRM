"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  LayoutDashboard, Users, KanbanSquare, CheckSquare, ChartNoAxesCombined,
  Plus, LogOut, X, CircleDollarSign, LoaderCircle, RefreshCw, UserPlus, ShieldCheck, MessageSquare, Zap, Settings as SettingsIcon
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase";

type Tab = "Overview" | "Customers" | "Pipeline" | "Tasks" | "Invoices" | "Messages" | "Automations" | "Reports" | "Staff" | "Billing" | "Settings";
type Profile = { id: string; workspace_id: string; full_name: string; role: string; is_active: boolean };
type BillingPlan = { id: string; code: string; name: string; description: string; currency: string; monthly_amount_minor: number | null; yearly_amount_minor: number | null; max_staff: number; max_customers: number; max_leads: number; monthly_message_limit: number; max_automations: number; is_free: boolean };
type WorkspaceSubscription = { status: string; billing_interval: string | null; current_period_end: string | null; cancel_at_period_end: boolean; stripe_customer_id: string | null; billing_plans: { name: string; code: string; max_staff: number; max_customers: number; max_leads: number; monthly_message_limit: number; max_automations: number } | null };
type StaffMember = { id: string; full_name: string; role: string; is_active: boolean; created_at: string };
type StaffInvitation = { id: string; email: string; role: string; invited_user_id: string | null; created_at: string; expires_at: string };
type Invoice = { id: string; customer_id: string; invoice_number: string; amount: number; currency: string; status: string; due_date: string | null; payment_url: string | null; created_at: string; customers: { name: string; company: string } | null };
type Customer = { id: string; name: string; company: string; email: string | null; phone?: string | null; whatsapp_opt_in?: boolean; status: "active" | "prospect" | "inactive"; lifetime_value: number; currency: string };
type Lead = { id: string; contact_name: string; company: string; value: number; currency: string; stage: "new" | "qualified" | "proposal" | "negotiation" | "won" | "lost" };
type Task = { id: string; title: string; due_at: string | null; status: "open" | "in_progress" | "done" };
type Communication = { id: string; channel: "email" | "whatsapp"; direction: "inbound" | "outbound"; recipient: string; subject: string | null; body: string; status: string; provider_reference: string | null; created_at: string; customers: { name: string } | null };
type FollowUpRule = { id: string; trigger_stage: Lead["stage"]; delay_days: number; task_title: string; assigned_to: string | null; is_active: boolean; created_at: string };
type ScheduledRule = { id: string; rule_type: "invoice_due" | "invoice_overdue" | "lead_inactive"; threshold_days: number; task_title: string; assigned_to: string | null; is_active: boolean; created_at: string };
type ScheduledMessage = { id: string; customer_id: string; created_by: string; channel: "email" | "whatsapp"; message_type: "text" | "template"; subject: string | null; body: string; template_name: string | null; scheduled_at: string; status: string; error_message: string | null; created_at: string; customers: { name: string } | null };
type IntegrationStatus = { provider: "email_resend" | "whatsapp_cloud" | "paystack" | "flutterwave" | "stripe"; config: Record<string,string>; connected_at: string };
type AuthMode = "signin" | "signup";
const money = (n: number, currency = "NGN") => new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(n || 0));
const stages: Lead["stage"][] = ["new", "qualified", "proposal", "negotiation", "won", "lost"];
const nice = (s: string) => s.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());

export default function Home() {
  const supabase = getSupabaseClient();
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [billingPlans, setBillingPlans] = useState<BillingPlan[]>([]);
  const [subscription, setSubscription] = useState<WorkspaceSubscription | null>(null);
  const [currency, setCurrency] = useState("NGN");
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus[]>([]);
  const [emailIntegration, setEmailIntegration] = useState({ secret: "", from_email: "" });
  const [whatsappIntegration, setWhatsappIntegration] = useState({ secret: "", phone_number_id: "", display_phone_number: "", graph_version: "v26.0" });
  const [paystackIntegration, setPaystackIntegration] = useState({ secret: "" });
  const [flutterwaveIntegration, setFlutterwaveIntegration] = useState({ secret: "" });
  const [stripeIntegration, setStripeIntegration] = useState({ secret: "", webhook_secret: "" });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitation[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [paymentTotals, setPaymentTotals] = useState<Record<string, number>>({});
  const [communications, setCommunications] = useState<Communication[]>([]);
  const [scheduledMessages, setScheduledMessages] = useState<ScheduledMessage[]>([]);
  const [followUpRules, setFollowUpRules] = useState<FollowUpRule[]>([]);
  const [scheduledRules, setScheduledRules] = useState<ScheduledRule[]>([]);
  const [scheduledRuleForm, setScheduledRuleForm] = useState({ rule_type: "invoice_due" as ScheduledRule["rule_type"], threshold_days: "3", task_title: "Remind customer about upcoming invoice", assigned_to: "" });
  const [ruleForm, setRuleForm] = useState({ trigger_stage: "qualified" as Lead["stage"], delay_days: "1", task_title: "Follow up with lead", assigned_to: "" });
  const [messageForm, setMessageForm] = useState({ customer_id: "", channel: "email" as "email" | "whatsapp", message_type: "text" as "text" | "template", subject: "", message: "", template_name: "", language_code: "en", template_parameters: "", scheduled_at: "" });
  const [whatsappNumber, setWhatsappNumber] = useState<{phone_number_id:string;display_phone_number:string|null}|null>(null);
  const [whatsappSetup, setWhatsappSetup] = useState({phone_number_id:"",display_phone_number:""});
  const [invoiceForm, setInvoiceForm] = useState({ customer_id: "", amount: "", due_date: "", payment_url: "" });
  const [paymentForm, setPaymentForm] = useState({ invoice_id: "", amount: "", reference: "", provider: "Bank transfer" });
  const [inviteForm, setInviteForm] = useState({ name: "", email: "", role: "sales_agent" });
  const [tab, setTab] = useState<Tab>("Overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [authMode, setAuthMode] = useState<AuthMode>("signin");
  const [authForm, setAuthForm] = useState({ name: "", workspace: "", email: "", password: "" });
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<"customer" | "lead" | "task" | "invite" | "invoice" | "payment" | null>(null);
  const [form, setForm] = useState({ name: "", company: "", email: "", phone: "", whatsapp_opt_in: false, value: "", title: "", due: "" });

  const loadWorkspace = useCallback(async (userId: string) => {
    if (!supabase) return;
    setLoading(true); setError("");
    const { data: p, error: profileError } = await supabase.from("profiles").select("id,workspace_id,full_name,role,is_active").eq("id", userId).single();
    if (profileError || !p?.workspace_id) {
      const { data: accessStatus } = await supabase.functions.invoke("workspace-access-status", { body: {} });
      if (accessStatus?.status === "suspended") {
        setError("This workspace has been suspended by NexaCRM. " + (accessStatus.suspension_reason ? "Reason: " + accessStatus.suspension_reason + " " : "") + "Contact NexaCRM support if you believe this is an error.");
      } else {
        setError("Your account is signed in, but its workspace profile was not found. Contact your workspace administrator.");
      }
      setProfile(null); setLoading(false); return;
    }
    setProfile(p as Profile);
    const { data: platformAccess } = await supabase.functions.invoke("platform-admin", { body: { action: "status" } });
    setIsPlatformAdmin(!!platformAccess?.is_platform_admin);
    const [{ data: subscriptionRow }, { data: plansData }] = await Promise.all([
      supabase.from("workspace_subscriptions").select("status,billing_interval,current_period_end,cancel_at_period_end,stripe_customer_id,billing_plans(name,code,max_staff,max_customers,max_leads,monthly_message_limit,max_automations)").eq("workspace_id", p.workspace_id).maybeSingle(),
      supabase.from("billing_plans").select("id,code,name,description,currency,monthly_amount_minor,yearly_amount_minor,max_staff,max_customers,max_leads,monthly_message_limit,max_automations,is_free").order("sort_order")
    ]);
    setSubscription((subscriptionRow || null) as WorkspaceSubscription | null);
    setBillingPlans((plansData || []) as BillingPlan[]);
    if (["admin", "super_admin"].includes(p.role)) {
      const { data: integrationData } = await supabase.functions.invoke("manage-workspace-integration", { body: { action: "status" } });
      const connections = (integrationData?.integrations || []) as IntegrationStatus[];
      setIntegrationStatus(connections);
      const emailConnection = connections.find(x => x.provider === "email_resend");
      const whatsappConnection = connections.find(x => x.provider === "whatsapp_cloud");
      if (emailConnection?.config?.from_email) setEmailIntegration(current => ({ ...current, from_email: emailConnection.config.from_email }));
      if (whatsappConnection?.config) setWhatsappIntegration(current => ({
        ...current,
        phone_number_id: whatsappConnection.config.phone_number_id || current.phone_number_id,
        display_phone_number: whatsappConnection.config.display_phone_number || "",
        graph_version: whatsappConnection.config.graph_version || "v26.0",
      }));
    } else setIntegrationStatus([]);
    const { data: workspaceSettings, error: workspaceSettingsError } = await supabase.from("workspaces").select("currency").eq("id", p.workspace_id).single();
    if (workspaceSettingsError) setError(workspaceSettingsError.message);
    setCurrency(workspaceSettings?.currency || "NGN");
    const [c, l, t, team, invites, invoiceRows, paymentRows, messageRows, ruleRows, scheduledRows, scheduledMessageRows] = await Promise.all([
      supabase.from("customers").select("id,name,company,email,phone,whatsapp_opt_in,status,lifetime_value,currency").order("created_at", { ascending: false }),
      supabase.from("leads").select("id,contact_name,company,value,currency,stage").order("created_at", { ascending: false }),
      supabase.from("tasks").select("id,title,due_at,status").order("created_at", { ascending: false }),
      supabase.from("profiles").select("id,full_name,role,is_active,created_at").eq("workspace_id", p.workspace_id).order("created_at", { ascending: true }),
      ["admin", "super_admin"].includes(p.role)
        ? supabase.from("workspace_invitations").select("id,email,role,invited_user_id,created_at,expires_at").eq("workspace_id", p.workspace_id).order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      supabase.from("invoices").select("id,customer_id,invoice_number,amount,currency,status,due_date,payment_url,created_at,customers(name,company)").order("created_at", { ascending: false }),
      supabase.from("payments").select("invoice_id,amount,status"),
      supabase.from("communication_logs").select("id,channel,direction,recipient,subject,body,status,provider_reference,created_at,customers(name)").order("created_at", { ascending: false }).limit(50),
      supabase.from("follow_up_rules").select("id,trigger_stage,delay_days,task_title,assigned_to,is_active,created_at").order("created_at", { ascending: false }),
      supabase.from("scheduled_task_rules").select("id,rule_type,threshold_days,task_title,assigned_to,is_active,created_at").order("created_at", { ascending: false }),
      supabase.from("scheduled_messages").select("id,customer_id,created_by,channel,message_type,subject,body,template_name,scheduled_at,status,error_message,created_at,customers(name)").order("scheduled_at", { ascending: false }).limit(50)
    ]);
    const dataError = c.error || l.error || t.error || team.error || invites.error || invoiceRows.error || paymentRows.error || messageRows.error || ruleRows.error || scheduledRows.error || scheduledMessageRows.error;
    if (dataError) setError(dataError.message);
    setCustomers((c.data || []) as Customer[]);
    setLeads((l.data || []) as Lead[]);
    setTasks((t.data || []) as Task[]);
    setStaff((team.data || []) as StaffMember[]);
    setInvitations((invites.data || []) as StaffInvitation[]);
    setInvoices((invoiceRows.data || []) as unknown as Invoice[]);
    setCommunications((messageRows.data || []) as unknown as Communication[]);
    setFollowUpRules((ruleRows.data || []) as FollowUpRule[]);
    setScheduledRules((scheduledRows.data || []) as ScheduledRule[]);
    setScheduledMessages((scheduledMessageRows.data || []) as unknown as ScheduledMessage[]);
    if (["admin","super_admin"].includes(p.role)) {
      const { data: wa } = await supabase.from("workspace_whatsapp_numbers").select("phone_number_id,display_phone_number").maybeSingle();
      setWhatsappNumber(wa || null);
      if (wa) setWhatsappSetup({ phone_number_id: wa.phone_number_id, display_phone_number: wa.display_phone_number || "" });
    }
    const totals: Record<string, number> = {};
    (paymentRows.data || []).filter((p: { invoice_id: string; amount: number; status: string }) => p.status === "paid").forEach((p: { invoice_id: string; amount: number }) => { totals[p.invoice_id] = (totals[p.invoice_id] || 0) + Number(p.amount); });
    setPaymentTotals(totals);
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
      if (!next) { setProfile(null); setIsPlatformAdmin(false); setCustomers([]); setLeads([]); setTasks([]); setLoading(false); }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [supabase]);

  useEffect(() => {
    if (user?.id) void loadWorkspace(user.id);
  }, [user?.id, loadWorkspace]);

  const filtered = useMemo(() => customers.filter(c => (c.name + " " + c.company + " " + (c.email || "")).toLowerCase().includes(query.toLowerCase())), [customers, query]);
  const pipelineValue = leads.filter(l => (l.currency || "NGN") === currency && !["won", "lost"].includes(l.stage)).reduce((sum, l) => sum + Number(l.value), 0);
  const customerValue = customers.filter(c => (c.currency || "NGN") === currency).reduce((sum, c) => sum + Number(c.lifetime_value), 0);
  const invoicesInCurrency = invoices.filter(inv => (inv.currency || "NGN") === currency);
  const invoicedInCurrency = invoicesInCurrency.reduce((sum, inv) => sum + Number(inv.amount), 0);
  const collectedInCurrency = invoicesInCurrency.reduce((sum, inv) => sum + (paymentTotals[inv.id] || 0), 0);
  const outstandingInCurrency = invoicesInCurrency.filter(inv => inv.status !== "void").reduce((sum, inv) => sum + Math.max(0, Number(inv.amount) - (paymentTotals[inv.id] || 0)), 0);
  const canManageFinance = ["admin", "super_admin", "accountant"].includes(profile?.role || "");
  const canManageBilling = ["admin", "super_admin"].includes(profile?.role || "");
  const activePlan = subscription?.billing_plans;

  const canManageAutomations = ["admin", "super_admin", "sales_manager"].includes(profile?.role || "");
  const formatMoney = (amount: number) => money(amount, currency);

  async function startSubscriptionCheckout(planCode: string, interval: "month" | "year") {
    if (!supabase || !canManageBilling) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: checkoutError } = await supabase.functions.invoke("create-workspace-subscription-checkout", { body: { plan_code: planCode, interval } });
    if (checkoutError || data?.error || !data?.checkout_url) {
      setError(data?.error || checkoutError?.message || "Could not start subscription checkout.");
      setSaving(false); return;
    }
    window.location.assign(data.checkout_url);
  }

  async function openBillingPortal() {
    if (!supabase || !canManageBilling) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: portalError } = await supabase.functions.invoke("create-workspace-billing-portal", { body: {} });
    if (portalError || data?.error || !data?.url) {
      setError(data?.error || portalError?.message || "Could not open billing portal.");
      setSaving(false); return;
    }
    window.location.assign(data.url);
  }

  async function saveWorkspaceCurrency(nextCurrency: string) {
    if (!supabase || !profile || !["admin", "super_admin"].includes(profile.role)) return;
    setSaving(true); setError(""); setNotice("");
    const { error: updateError } = await supabase.from("workspaces").update({ currency: nextCurrency }).eq("id", profile.workspace_id);
    if (updateError) setError(updateError.message);
    else { setCurrency(nextCurrency); setNotice("Workspace currency updated. New invoices will use " + nextCurrency + ". Existing invoices keep their original currency."); }
    setSaving(false);
  }

  async function refreshIntegrationStatus() {
    if (!supabase) return;
    const { data, error: statusError } = await supabase.functions.invoke("manage-workspace-integration", { body: { action: "status" } });
    if (statusError || data?.error) { setError(data?.error || statusError?.message || "Could not refresh integration status."); return; }
    setIntegrationStatus((data?.integrations || []) as IntegrationStatus[]);
  }

  async function saveIntegration(provider: IntegrationStatus["provider"], fields: Record<string,string>) {
    if (!supabase) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: saveError } = await supabase.functions.invoke("manage-workspace-integration", { body: { action: "save", provider, ...fields } });
    if (saveError || data?.error || !data?.ok) setError(data?.error || saveError?.message || "Could not save provider connection.");
    else {
      if (provider === "email_resend") setEmailIntegration({ secret: "", from_email: emailIntegration.from_email });
      if (provider === "whatsapp_cloud") setWhatsappIntegration({ secret: "", phone_number_id: whatsappIntegration.phone_number_id, display_phone_number: whatsappIntegration.display_phone_number, graph_version: whatsappIntegration.graph_version });
      if (provider === "paystack") setPaystackIntegration({ secret: "" });
      if (provider === "flutterwave") setFlutterwaveIntegration({ secret: "" });
      if (provider === "stripe") setStripeIntegration({ secret: "", webhook_secret: "" });
      setNotice("Provider connection saved securely for this workspace.");
      await refreshIntegrationStatus();
    }
    setSaving(false);
  }

  async function disconnectIntegration(provider: IntegrationStatus["provider"]) {
    if (!supabase || !window.confirm("Disconnect this provider from the current workspace?")) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: disconnectError } = await supabase.functions.invoke("manage-workspace-integration", { body: { action: "disconnect", provider } });
    if (disconnectError || data?.error || !data?.ok) setError(data?.error || disconnectError?.message || "Could not disconnect provider.");
    else { setNotice("Provider disconnected."); await refreshIntegrationStatus(); }
    setSaving(false);
  }

  const integrationConnected = (provider: IntegrationStatus["provider"]) => integrationStatus.some(x => x.provider === provider);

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

  async function createInvoice(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !profile || !user || !canManageFinance) return;
    setSaving(true); setError("");
    const invoiceNumber = "NEX-" + new Date().toISOString().slice(0, 10).replaceAll("-", "") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
    const { error: invoiceError } = await supabase.from("invoices").insert({
      workspace_id: profile.workspace_id, customer_id: invoiceForm.customer_id,
      invoice_number: invoiceNumber, amount: Number(invoiceForm.amount), currency,
      status: "draft", due_date: invoiceForm.due_date || null, payment_url: invoiceForm.payment_url.trim() || null
    });
    if (invoiceError) setError(invoiceError.message);
    else { setNotice("Invoice created."); setModal(null); setInvoiceForm({ customer_id: "", amount: "", due_date: "", payment_url: "" }); await loadWorkspace(user.id); }
    setSaving(false);
  }

  async function sendCustomerMessage(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !user || !profile) return;
    setSaving(true); setError(""); setNotice("");
    const params = messageForm.template_parameters.split("\n").map(x => x.trim()).filter(Boolean);
    if (messageForm.scheduled_at) {
      const scheduledAt = new Date(messageForm.scheduled_at);
      if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
        setError("Choose a future date and time for the scheduled message."); setSaving(false); return;
      }
      if (messageForm.channel === "whatsapp" && messageForm.message_type !== "template") {
        setError("Scheduled WhatsApp messages must use an approved template. Free-form text is not scheduled because the 24-hour messaging window may expire."); setSaving(false); return;
      }
      const customer = customers.find(x => x.id === messageForm.customer_id);
      if (messageForm.channel === "whatsapp" && !customer?.whatsapp_opt_in) {
        setError("This customer has not opted in to WhatsApp messages."); setSaving(false); return;
      }
      const { error: scheduleError } = await supabase.from("scheduled_messages").insert({
        workspace_id: profile.workspace_id, customer_id: messageForm.customer_id, created_by: user.id,
        channel: messageForm.channel, message_type: messageForm.channel === "email" ? "text" : "template",
        subject: messageForm.channel === "email" ? messageForm.subject.trim() : null,
        body: messageForm.channel === "email" ? messageForm.message.trim() : "",
        template_name: messageForm.channel === "whatsapp" ? messageForm.template_name.trim() : null,
        language_code: messageForm.channel === "whatsapp" ? messageForm.language_code.trim() : null,
        template_parameters: messageForm.channel === "whatsapp" ? params : [],
        scheduled_at: scheduledAt.toISOString()
      });
      if (scheduleError) setError(scheduleError.message);
      else {
        setNotice("Message scheduled. It will be sent automatically when the scheduled worker is activated.");
        setMessageForm({ ...messageForm, subject: "", message: "", template_parameters: "", scheduled_at: "" });
        await loadWorkspace(user.id);
      }
      setSaving(false); return;
    }
    const payload = { ...messageForm, template_parameters: params };
    const { data, error: sendError } = await supabase.functions.invoke("send-customer-message", { body: payload });
    if (sendError || data?.error || !data?.ok) setError(data?.error || sendError?.message || "Could not send this message.");
    else {
      setNotice((messageForm.channel === "email" ? "Email" : "WhatsApp message") + " accepted by the provider.");
      setMessageForm({ ...messageForm, subject: "", message: "", template_parameters: "", scheduled_at: "" });
      await loadWorkspace(user.id);
    }
    setSaving(false);
  }

  async function cancelScheduledMessage(message: ScheduledMessage) {
    if (!supabase || !user) return;
    const { error: cancelError } = await supabase.from("scheduled_messages").delete().eq("id", message.id).eq("status", "pending");
    if (cancelError) setError(cancelError.message);
    else { setNotice("Scheduled message cancelled."); await loadWorkspace(user.id); }
  }

  async function startPaystackPayment(invoiceId: string) {
    if (!supabase || !canManageFinance) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: initError } = await supabase.functions.invoke("initialize-paystack-payment", {
      body: { invoice_id: invoiceId }
    });
    if (initError || data?.error || !data?.authorization_url) {
      setError(data?.error || initError?.message || "Could not start Paystack checkout.");
      setSaving(false);
      return;
    }
    window.location.assign(data.authorization_url);
  }

  async function startStripePayment(invoiceId: string) {
    if (!supabase || !canManageFinance) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: initError } = await supabase.functions.invoke("initialize-stripe-payment", { body: { invoice_id: invoiceId } });
    if (initError || data?.error || !data?.checkout_url) { setError(data?.error || initError?.message || "Could not start Stripe checkout."); setSaving(false); return; }
    window.location.assign(data.checkout_url);
  }
  async function startFlutterwavePayment(invoiceId: string) {
    if (!supabase || !canManageFinance) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: initError } = await supabase.functions.invoke("initialize-flutterwave-payment", { body: { invoice_id: invoiceId } });
    if (initError || data?.error || !data?.checkout_url) {
      setError(data?.error || initError?.message || "Could not start Flutterwave checkout.");
      setSaving(false);
      return;
    }
    window.location.assign(data.checkout_url);
  }

  useEffect(() => {
    if (!supabase || !user?.id) return;
    const params = new URLSearchParams(window.location.search);
    const flutterwaveInvoice = params.get("flutterwave_invoice");
    const transactionId = params.get("transaction_id");
    if (flutterwaveInvoice && transactionId) {
      window.history.replaceState({}, "", window.location.pathname);
      let cancelled = false;
      setSaving(true); setError(""); setNotice("Verifying your Flutterwave payment…");
      supabase.functions.invoke("verify-flutterwave-payment", { body: { invoice_id: flutterwaveInvoice, transaction_id: transactionId } })
        .then(async ({ data, error: verifyError }) => {
          if (cancelled) return;
          if (verifyError || data?.error || !data?.ok) {
            setNotice("");
            setError(data?.error || verifyError?.message || "Flutterwave verification could not be completed.");
          } else {
            setNotice("Flutterwave payment verified and applied to the invoice.");
            await loadWorkspace(user.id);
          }
          setSaving(false);
        });
      return () => { cancelled = true; };
    }
    const stripeInvoice = params.get("stripe_invoice");
    const stripeSession = params.get("session_id");
    if (stripeInvoice && stripeSession) {
      window.history.replaceState({}, "", window.location.pathname);
      let cancelled = false;
      setSaving(true); setError(""); setNotice("Verifying your Stripe payment…");
      supabase.functions.invoke("verify-stripe-payment", { body: { invoice_id: stripeInvoice, session_id: stripeSession } })
        .then(async ({ data, error: verifyError }) => {
          if (cancelled) return;
          if (verifyError || data?.error || !data?.ok) { setNotice(""); setError(data?.error || verifyError?.message || "Stripe verification could not be completed."); }
          else { setNotice("Stripe payment verified and applied to the invoice."); await loadWorkspace(user.id); }
          setSaving(false);
        });
      return () => { cancelled = true; };
    }
    const reference = params.get("reference");
    const invoiceId = params.get("paystack_invoice");
    if (!reference || !invoiceId) return;
    window.history.replaceState({}, "", window.location.pathname);
    let cancelled = false;
    setSaving(true); setError(""); setNotice("Verifying your Paystack payment…");
    supabase.functions.invoke("verify-paystack-payment", {
      body: { invoice_id: invoiceId, reference }
    }).then(async ({ data, error: verifyError }) => {
      if (cancelled) return;
      if (verifyError || data?.error || !data?.ok) {
        setNotice("");
        setError(data?.error || verifyError?.message || "Payment verification could not be completed.");
      } else {
        setNotice("Paystack payment verified and applied to the invoice.");
        await loadWorkspace(user.id);
      }
      setSaving(false);
    });
    return () => { cancelled = true; };
  }, [supabase, user?.id, loadWorkspace]);

  async function recordPayment(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !user || !canManageFinance) return;
    setSaving(true); setError("");
    const { data, error: paymentError } = await supabase.rpc("record_invoice_payment", {
      target_invoice_id: paymentForm.invoice_id,
      payment_amount: Number(paymentForm.amount),
      payment_reference: paymentForm.reference.trim() || null,
      payment_provider: paymentForm.provider.trim() || "manual"
    });
    if (paymentError) setError(paymentError.message);
    else { setNotice("Payment recorded successfully."); setModal(null); setPaymentForm({ invoice_id: "", amount: "", reference: "", provider: "Bank transfer" }); await loadWorkspace(user.id); }
    setSaving(false);
  }

  async function saveRecord(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !profile || !user) return;
    setSaving(true); setError("");
    let result: { error: { message: string } | null };
    if (modal === "customer") {
      result = await supabase.from("customers").insert({ workspace_id: profile.workspace_id, owner_id: user.id, name: form.name.trim(), company: form.company.trim(), email: form.email.trim() || null, phone: form.phone.trim() || null, whatsapp_opt_in: form.whatsapp_opt_in, lifetime_value: Number(form.value) || 0, currency, status: "prospect" });
    } else if (modal === "lead") {
      result = await supabase.from("leads").insert({ workspace_id: profile.workspace_id, owner_id: user.id, contact_name: form.name.trim(), company: form.company.trim(), value: Number(form.value) || 0, currency, stage: "new" });
    } else {
      result = await supabase.from("tasks").insert({ workspace_id: profile.workspace_id, assigned_to: user.id, title: form.title.trim(), due_at: form.due ? new Date(form.due + "T12:00:00").toISOString() : null, status: "open" });
    }
    if (result.error) setError(result.error.message);
    else { setModal(null); setForm({ name: "", company: "", email: "", phone: "", whatsapp_opt_in: false, value: "", title: "", due: "" }); await loadWorkspace(user.id); }
    setSaving(false);
  }

  async function saveFollowUpRule(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !profile || !user) return;
    setSaving(true); setError("");
    const { error: ruleError } = await supabase.from("follow_up_rules").insert({
      workspace_id: profile.workspace_id, created_by: user.id, trigger_stage: ruleForm.trigger_stage,
      delay_days: Number(ruleForm.delay_days), task_title: ruleForm.task_title.trim(),
      assigned_to: ruleForm.assigned_to || null, is_active: true
    });
    if (ruleError) setError(ruleError.message);
    else { setNotice("Follow-up automation created."); setRuleForm({ ...ruleForm, task_title: "Follow up with lead" }); await loadWorkspace(user.id); }
    setSaving(false);
  }

  async function toggleFollowUpRule(rule: FollowUpRule) {
    if (!supabase || !user) return;
    const { error: ruleError } = await supabase.from("follow_up_rules").update({ is_active: !rule.is_active }).eq("id", rule.id);
    if (ruleError) setError(ruleError.message); else await loadWorkspace(user.id);
  }

  async function saveScheduledRule(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !profile || !user) return;
    setSaving(true); setError("");
    const { error: ruleError } = await supabase.from("scheduled_task_rules").insert({
      workspace_id: profile.workspace_id, created_by: user.id, rule_type: scheduledRuleForm.rule_type,
      threshold_days: Number(scheduledRuleForm.threshold_days), task_title: scheduledRuleForm.task_title.trim(),
      assigned_to: scheduledRuleForm.assigned_to || null, is_active: true
    });
    if (ruleError) setError(ruleError.message);
    else { setNotice("Scheduled follow-up rule created. NexaCRM checks these rules every day at 9:00 AM Lagos time."); setScheduledRuleForm({ ...scheduledRuleForm, task_title: "Follow up with customer" }); await loadWorkspace(user.id); }
    setSaving(false);
  }

  async function toggleScheduledRule(rule: ScheduledRule) {
    if (!supabase || !user) return;
    const { error: ruleError } = await supabase.from("scheduled_task_rules").update({ is_active: !rule.is_active }).eq("id", rule.id);
    if (ruleError) setError(ruleError.message); else await loadWorkspace(user.id);
  }

  async function toggleWhatsAppConsent(customer: Customer) {
    if (!supabase || !user) return;
    const { error: updateError } = await supabase.from("customers").update({ whatsapp_opt_in: !customer.whatsapp_opt_in }).eq("id", customer.id);
    if (updateError) setError(updateError.message); else { setNotice("WhatsApp consent preference updated."); await loadWorkspace(user.id); }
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

  function renderInvoiceRow(inv: Invoice) {
    const paid = paymentTotals[inv.id] || 0;
    const balance = Math.max(0, Number(inv.amount) - paid);
    const overdue = Boolean(inv.due_date && new Date(inv.due_date + "T23:59:59") < new Date() && balance > 0 && inv.status !== "void");
    const status = inv.status === "paid" || balance <= 0 ? "paid" : overdue ? "overdue" : inv.status;
    return (
      <tr key={inv.id}>
        <td><strong>{inv.invoice_number}</strong></td>
        <td>{inv.customers?.name || "Customer"}</td>
        <td>{inv.due_date ? new Date(inv.due_date + "T00:00:00").toLocaleDateString() : "—"}</td>
        <td>{money(Number(inv.amount), inv.currency || currency)}</td>
        <td>{money(paid, inv.currency || currency)}</td>
        <td><span className={"pill " + (status === "paid" ? "green" : status === "overdue" ? "red" : "orange")}>{nice(status)}</span></td>
        <td>
          {canManageFinance && balance > 0 && inv.status !== "void" ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {inv.payment_url && <a className="btn secondary" href={inv.payment_url} target="_blank" rel="noreferrer">Open payment link</a>}
              {!inv.payment_url && integrationConnected("flutterwave") && <button className="btn secondary" disabled={saving} onClick={() => startFlutterwavePayment(inv.id)}>Pay with Flutterwave</button>}
              {!inv.payment_url && integrationConnected("stripe") && <button className="btn secondary" disabled={saving} onClick={() => startStripePayment(inv.id)}>Pay with Stripe</button>}
              {!inv.payment_url && (inv.currency || currency) === "NGN" && integrationConnected("paystack") && <button className="btn secondary" disabled={saving} onClick={() => startPaystackPayment(inv.id)}>Pay with Paystack</button>}
              <button className="btn secondary" onClick={() => { setPaymentForm({ invoice_id: inv.id, amount: String(balance), reference: "", provider: "Bank transfer" }); setModal("payment"); }}>Record payment</button>
            </div>
          ) : "—"}
        </td>
      </tr>
    );
  }

  if (!supabase) return <main className="auth-shell"><section className="auth-card"><div className="brand auth-brand">nexa<span>crm.</span></div><h1>Connect your Supabase project</h1><p>Add the project URL and publishable key to your local <code>.env.local</code> file, then restart the app.</p><pre>NEXT_PUBLIC_SUPABASE_URL=https://eityouqodufhqccwtgxc.supabase.co{String.fromCharCode(10)}NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_publishable_key</pre></section></main>;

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
    { name: "Invoices", icon: CircleDollarSign }, { name: "Messages", icon: MessageSquare }, { name: "Automations", icon: Zap }, { name: "Reports", icon: ChartNoAxesCombined },
    ...(profile && ["admin", "super_admin"].includes(profile.role) ? [{ name: "Staff" as Tab, icon: ShieldCheck }, { name: "Billing" as Tab, icon: CircleDollarSign }, { name: "Settings" as Tab, icon: SettingsIcon }] : [])
  ];

  const invoiceRows = invoices.map(renderInvoiceRow);

  return <div className="shell">
    <aside className="sidebar"><div className="brand">nexa<span>crm.</span></div><div className="nav-label">Workspace</div><nav className="nav-list">{nav.map(n => <button key={n.name} className={"nav-item " + (tab === n.name ? "active" : "")} onClick={() => { setTab(n.name); setQuery(""); }}><n.icon size={17}/>{n.name}</button>)}{isPlatformAdmin && <a href="/platform-admin" className="nav-item"><ShieldCheck size={17}/>Platform Admin</a>}</nav><div className="side-bottom"><div className="nav-item"><div className="avatar">{(profile?.full_name || user.email || "U").slice(0, 1).toUpperCase()}</div><div>{profile?.full_name || user.email}<div className="sub" style={{ color: "#9ba9c2" }}>{nice(profile?.role || "member")}</div></div></div><button className="nav-item" onClick={signOut}><LogOut size={16}/>Sign out</button></div></aside>
    <main className="main"><header className="topbar"><div><div className="eyebrow">{profile?.full_name ? "Workspace / " + tab : tab}</div><h1>{tab === "Overview" ? "Your business at a glance" : tab}</h1></div><div className="user"><button className="btn secondary" onClick={() => user && loadWorkspace(user.id)} aria-label="Refresh data"><RefreshCw size={15}/></button><div className="avatar">{(profile?.full_name || user.email || "U").slice(0, 1).toUpperCase()}</div><span>{profile?.full_name || user.email}</span></div></header>
      {error && <div className="alert error" style={{ marginBottom: 16 }}>{error}</div>}{notice && <div className="alert" style={{ marginBottom: 16 }}>{notice}</div>}
      {loading ? <div className="loading"><LoaderCircle className="spin"/> Loading your workspace…</div> : <>
      {tab === "Overview" && <><div className="eyebrow">Live records from your shared workspace.</div><section className="stats">
        <Stat icon={<Users size={17}/>} label="Total customers" value={String(customers.length)} foot="Saved in this workspace"/>
        <Stat icon={<CircleDollarSign size={17}/>} label="Pipeline value" value={formatMoney(pipelineValue)} foot={"Open opportunities in " + currency}/>
        <Stat icon={<CheckSquare size={17}/>} label="Open tasks" value={String(tasks.filter(t => t.status !== "done").length)} foot="Tasks to complete"/>
        <Stat icon={<ChartNoAxesCombined size={17}/>} label="Active leads" value={String(leads.filter(l => !["won", "lost"].includes(l.stage)).length)} foot="Open sales opportunities"/>
      </section><div className="content-grid"><section className="card"><h2 className="section-title">Recent customers</h2><CustomerTable customers={customers.slice(0, 5)} onToggleConsent={toggleWhatsAppConsent} currency={currency}/><button className="btn secondary" style={{ marginTop: 14 }} onClick={() => setTab("Customers")}>View customers</button></section><section className="card"><h2 className="section-title">Tasks & reminders</h2><TaskList tasks={tasks.slice(0, 5)} toggle={toggleTask}/><button className="btn secondary" style={{ marginTop: 14 }} onClick={() => setTab("Tasks")}>View tasks</button></section></div></>}
      {tab === "Customers" && <><div className="toolbar"><input className="search" style={{ flex: 1 }} placeholder="Search customers…" value={query} onChange={e => setQuery(e.target.value)}/><button className="btn" onClick={() => setModal("customer")}><Plus size={15}/> Add customer</button></div><div className="page-card"><CustomerTable customers={filtered} onToggleConsent={toggleWhatsAppConsent} currency={currency}/></div></>}
      {tab === "Pipeline" && <><div className="toolbar"><div className="eyebrow">Move deals through your sales stages.</div><button className="btn" style={{ marginLeft: "auto" }} onClick={() => setModal("lead")}><Plus size={15}/> Add lead</button></div><div className="pipeline">{stages.map(stage => <div className="stage" key={stage}><div className="stage-head">{nice(stage)}<span>{leads.filter(l => l.stage === stage).length}</span></div>{leads.filter(l => l.stage === stage).map(l => <div className="lead" key={l.id}><strong>{l.contact_name}</strong><small>{l.company}</small><p style={{ fontWeight: 700, margin: "10px 0" }}>{money(l.value, l.currency || currency)}</p><select aria-label={"Move " + l.contact_name} value={l.stage} onChange={e => moveLead(l.id, e.target.value as Lead["stage"])}>{stages.map(s => <option key={s} value={s}>{nice(s)}</option>)}</select></div>)}</div>)}</div></>}
      {tab === "Tasks" && <><div className="toolbar"><div className="eyebrow">Shared follow-ups for your team.</div><button className="btn" style={{ marginLeft: "auto" }} onClick={() => setModal("task")}><Plus size={15}/> Add task</button></div><div className="page-card"><TaskList tasks={tasks} toggle={toggleTask}/></div></>}
      {tab === "Automations" && <><div className="toolbar"><div className="eyebrow">Create tasks automatically when a lead reaches a sales stage.</div></div>{canManageAutomations && <div className="page-card" style={{ marginBottom: 16 }}><h2 className="section-title">New lead follow-up rule</h2><form onSubmit={saveFollowUpRule}><div className="form-row"><div className="field"><label>When a lead enters</label><select value={ruleForm.trigger_stage} onChange={e => setRuleForm({ ...ruleForm, trigger_stage: e.target.value as Lead["stage"] })}>{stages.map(s => <option key={s} value={s}>{nice(s)}</option>)}</select></div><div className="field"><label>Create task after (days)</label><input type="number" min="0" max="365" value={ruleForm.delay_days} onChange={e => setRuleForm({ ...ruleForm, delay_days: e.target.value })}/></div></div><div className="field"><label>Task title</label><input required maxLength={180} value={ruleForm.task_title} onChange={e => setRuleForm({ ...ruleForm, task_title: e.target.value })}/></div><div className="field"><label>Assign to</label><select value={ruleForm.assigned_to} onChange={e => setRuleForm({ ...ruleForm, assigned_to: e.target.value })}><option value="">Lead owner</option>{staff.filter(s => s.is_active).map(s => <option key={s.id} value={s.id}>{s.full_name || nice(s.role)}</option>)}</select></div><button className="btn" disabled={saving || !ruleForm.task_title.trim()}>{saving ? "Saving…" : "Create automation"}</button></form></div>}<div className="page-card"><h2 className="section-title">Lead follow-up rules</h2><div className="table-wrap"><table><thead><tr><th>Lead stage</th><th>Delay</th><th>Task created</th><th>Assigned to</th><th>Status</th></tr></thead><tbody>{followUpRules.map(rule => <tr key={rule.id}><td>{nice(rule.trigger_stage)}</td><td>{rule.delay_days} day{rule.delay_days === 1 ? "" : "s"}</td><td>{rule.task_title}</td><td>{staff.find(s => s.id === rule.assigned_to)?.full_name || "Lead owner"}</td><td>{canManageAutomations ? <label className="check-row"><input type="checkbox" checked={rule.is_active} onChange={() => toggleFollowUpRule(rule)}/>{rule.is_active ? "Active" : "Paused"}</label> : nice(rule.is_active ? "active" : "paused")}</td></tr>)}</tbody></table>{!followUpRules.length && <div className="empty">No follow-up rules yet.</div>}</div></div><p className="sub" style={{ marginTop: 12 }}>Rules create one task per lead when it enters the selected stage. Re-entering a stage will not create duplicates from the same rule.</p><div className="page-card" style={{ marginTop: 16 }}><h2 className="section-title">Scheduled customer follow-ups</h2><p className="sub" style={{ marginBottom: 14 }}>NexaCRM checks invoices and inactive leads every day at 9:00 AM Lagos time and creates team tasks. These rules do not send customer messages.</p>{canManageAutomations && <form onSubmit={saveScheduledRule} style={{ marginBottom: 18 }}><div className="form-row"><div className="field"><label>When to create a task</label><select value={scheduledRuleForm.rule_type} onChange={e => { const type=e.target.value as ScheduledRule["rule_type"]; setScheduledRuleForm({ ...scheduledRuleForm, rule_type:type, threshold_days:type==="invoice_due"?"3":type==="lead_inactive"?"7":"0", task_title:type==="invoice_due"?"Remind customer about upcoming invoice":type==="invoice_overdue"?"Follow up on overdue invoice":"Follow up with inactive lead" }); }}><option value="invoice_due">Invoice due soon</option><option value="invoice_overdue">Invoice becomes overdue</option><option value="lead_inactive">Lead has been inactive</option></select></div><div className="field"><label>{scheduledRuleForm.rule_type === "invoice_due" ? "Days before due date" : scheduledRuleForm.rule_type === "lead_inactive" ? "Days without an update" : "Overdue threshold"}</label><input type="number" min={scheduledRuleForm.rule_type === "invoice_overdue" ? "0" : "1"} max="365" value={scheduledRuleForm.threshold_days} disabled={scheduledRuleForm.rule_type === "invoice_overdue"} onChange={e => setScheduledRuleForm({ ...scheduledRuleForm, threshold_days: e.target.value })}/></div></div><div className="field"><label>Task title</label><input required maxLength={180} value={scheduledRuleForm.task_title} onChange={e => setScheduledRuleForm({ ...scheduledRuleForm, task_title: e.target.value })}/></div><div className="field"><label>Assign to</label><select value={scheduledRuleForm.assigned_to} onChange={e => setScheduledRuleForm({ ...scheduledRuleForm, assigned_to: e.target.value })}><option value="">Customer or lead owner</option>{staff.filter(s => s.is_active).map(s => <option key={s.id} value={s.id}>{s.full_name || nice(s.role)}</option>)}</select></div><button className="btn" disabled={saving || !scheduledRuleForm.task_title.trim()}>{saving ? "Saving…" : "Create scheduled rule"}</button></form>}<div className="table-wrap"><table><thead><tr><th>Trigger</th><th>Timing</th><th>Task</th><th>Assignee</th><th>Status</th></tr></thead><tbody>{scheduledRules.map(rule => <tr key={rule.id}><td>{rule.rule_type === "invoice_due" ? "Invoice due soon" : rule.rule_type === "invoice_overdue" ? "Invoice overdue" : "Inactive lead"}</td><td>{rule.rule_type === "invoice_due" ? rule.threshold_days + " days before due" : rule.rule_type === "lead_inactive" ? rule.threshold_days + " days inactive" : "When overdue"}</td><td>{rule.task_title}</td><td>{staff.find(s => s.id === rule.assigned_to)?.full_name || "Record owner"}</td><td>{canManageAutomations ? <label className="check-row"><input type="checkbox" checked={rule.is_active} onChange={() => toggleScheduledRule(rule)}/>{rule.is_active ? "Active" : "Paused"}</label> : nice(rule.is_active ? "active" : "paused")}</td></tr>)}</tbody></table>{!scheduledRules.length && <div className="empty">No scheduled follow-up rules yet.</div>}</div></div></>}
      {tab === "Invoices" && (
        <section>
          <div className="toolbar">
            <div className="eyebrow">Invoices and payments for your workspace.</div>
            {canManageFinance && <button className="btn" style={{ marginLeft: "auto" }} onClick={() => { setInvoiceForm({ customer_id: customers[0]?.id || "", amount: "", due_date: "", payment_url: "" }); setModal("invoice"); }}><Plus size={15}/> Create invoice</button>}
          </div>
          <section className="stats">
            <Stat label="Invoices" value={String(invoices.length)} foot="All workspace invoices"/>
            <Stat label="Invoiced" value={formatMoney(invoicedInCurrency)} foot={"Total value in " + currency}/>
            <Stat label="Collected" value={formatMoney(collectedInCurrency)} foot={"Recorded payments in " + currency}/>
            <Stat label="Outstanding" value={formatMoney(outstandingInCurrency)} foot={"Remaining in " + currency}/>
          </section>
          <div className="page-card">
            <div className="table-wrap">
              <table>
                <thead><tr><th>Invoice</th><th>Customer</th><th>Due date</th><th>Amount</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>{invoiceRows}</tbody>
              </table>
              {!invoices.length && <div className="empty">No invoices yet. Create your first invoice.</div>}
            </div>
          </div>
        </section>
      )}
      {tab === "Messages" && <><p className="sub" style={{ marginBottom: 12 }}>Email and WhatsApp delivery use the provider accounts connected in Workspace Settings.</p><div className="page-card"><h2 className="section-title">Send a customer message</h2><p className="sub" style={{ marginBottom: 16 }}>Send an email or WhatsApp message to a saved customer. Delivery depends on your provider account and its messaging rules.</p><form onSubmit={sendCustomerMessage}><div className="form-row"><div className="field"><label>Customer</label><select required value={messageForm.customer_id} onChange={e => setMessageForm({ ...messageForm, customer_id: e.target.value })}><option value="">Choose a customer</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}{c.company ? " · " + c.company : ""}</option>)}</select></div><div className="field"><label>Channel</label><select value={messageForm.channel} onChange={e => setMessageForm({ ...messageForm, channel: e.target.value as "email" | "whatsapp" })}><option value="email">Email</option><option value="whatsapp">WhatsApp</option></select></div></div>{messageForm.channel === "email" && <div className="field"><label>Email subject</label><input required maxLength={180} value={messageForm.subject} onChange={e => setMessageForm({ ...messageForm, subject: e.target.value })} placeholder="A quick update from our team"/></div>}{messageForm.channel === "whatsapp" && <div className="field"><label>WhatsApp message type</label><select value={messageForm.message_type} onChange={e => setMessageForm({ ...messageForm, message_type: e.target.value as "text" | "template" })}><option value="text">Free-form text (24-hour window)</option><option value="template">Approved template</option></select></div>}{messageForm.channel === "whatsapp" && messageForm.message_type === "template" ? <><div className="form-row"><div className="field"><label>Approved template name</label><input required value={messageForm.template_name} onChange={e => setMessageForm({ ...messageForm, template_name: e.target.value })} placeholder="appointment_reminder"/></div><div className="field"><label>Language code</label><input required value={messageForm.language_code} onChange={e => setMessageForm({ ...messageForm, language_code: e.target.value })} placeholder="en or en_US"/></div></div><div className="field"><label>Body parameters (one per line, in template order)</label><textarea rows={4} value={messageForm.template_parameters} onChange={e => setMessageForm({ ...messageForm, template_parameters: e.target.value })} placeholder={["Ada", "Tuesday", "10:00 AM"].join(String.fromCharCode(10))}/></div><p className="sub">The template must already be approved in WhatsApp Manager. Match the parameter order and language exactly.</p></> : <div className="field"><label>Message</label><textarea required rows={6} maxLength={messageForm.channel === "whatsapp" ? 4096 : 20000} value={messageForm.message} onChange={e => setMessageForm({ ...messageForm, message: e.target.value })} placeholder="Write your message…"/></div>}{messageForm.channel === "whatsapp" && <p className="sub" style={{ marginBottom: 12 }}>WhatsApp messages can be sent only to customers who have opted in. Free-form text is limited to the 24-hour customer service window; approved templates can be used outside it. Scheduled WhatsApp sends require approved templates.</p>}<div className="field"><label>Schedule for later (optional)</label><input type="datetime-local" value={messageForm.scheduled_at} onChange={e => setMessageForm({ ...messageForm, scheduled_at: e.target.value })}/></div><button className="btn" disabled={saving || !messageForm.customer_id || (messageForm.channel === "email" ? !messageForm.message.trim() || !messageForm.subject.trim() : messageForm.message_type === "template" ? !messageForm.template_name.trim() : !messageForm.message.trim()) || (!!messageForm.scheduled_at && messageForm.channel === "whatsapp" && messageForm.message_type !== "template")}>{saving ? "Working…" : messageForm.scheduled_at ? "Schedule message" : "Send message"}</button></form></div><div className="page-card" style={{ marginTop: 16 }}><h2 className="section-title">Scheduled messages</h2><div className="table-wrap"><table><thead><tr><th>Customer</th><th>Channel</th><th>Scheduled for</th><th>Message</th><th>Status</th><th>Action</th></tr></thead><tbody>{scheduledMessages.map(m => <tr key={m.id}><td>{m.customers?.name || "Customer"}</td><td>{nice(m.channel)}</td><td>{new Date(m.scheduled_at).toLocaleString()}</td><td>{m.channel === "whatsapp" ? "Template: " + (m.template_name || "") : (m.subject || m.body).slice(0,90)}</td><td><span className={"pill " + (m.status === "sent" ? "green" : m.status === "failed" ? "red" : "gray")}>{nice(m.status)}</span>{m.error_message && <div className="sub">{m.error_message}</div>}</td><td>{m.status === "pending" && m.created_by === user?.id ? <button className="btn secondary" onClick={() => cancelScheduledMessage(m)}>Cancel</button> : "—"}</td></tr>)}</tbody></table>{!scheduledMessages.length && <div className="empty">No scheduled messages yet.</div>}</div></div><div className="page-card" style={{ marginTop: 16 }}><h2 className="section-title">Recent messages</h2><div className="table-wrap"><table><thead><tr><th>Customer</th><th>Direction</th><th>Channel</th><th>Recipient</th><th>Message</th><th>Status</th><th>Sent</th></tr></thead><tbody>{communications.map(m => <tr key={m.id}><td>{m.customers?.name || "Unknown sender"}</td><td>{nice(m.direction)}</td><td>{nice(m.channel)}</td><td>{m.recipient}</td><td style={{ maxWidth: 260 }}><div>{m.subject || m.body}</div><div className="sub">{m.body.slice(0, 90)}{m.body.length > 90 ? "…" : ""}</div></td><td><span className={"pill " + (["sent","received","delivered","read"].includes(m.status) ? "green" : "red")}>{nice(m.status)}</span></td><td>{new Date(m.created_at).toLocaleString()}</td></tr>)}</tbody></table>{!communications.length && <div className="empty">No messages yet. Inbound WhatsApp replies will appear here after the webhook is connected.</div>}</div></div></>}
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
      {tab === "Billing" && <div className="settings-stack">
        <div className="page-card">
          <div className="section-head"><div><h2 className="section-title">Workspace subscription</h2><p className="sub">Manage the plan and billing for this business workspace.</p></div>{subscription?.stripe_customer_id && <button className="btn secondary" disabled={saving} onClick={openBillingPortal}>Manage billing</button>}</div>
          <div className="stats">
            <Stat icon={<ShieldCheck size={17}/>} label="Current plan" value={activePlan?.name || "Not assigned"} foot={nice(subscription?.status || "unknown")}/>
            <Stat icon={<Users size={17}/>} label="Customers" value={String(customers.length)} foot={"Limit: " + (activePlan?.max_customers ?? "—")}/>
            <Stat icon={<Users size={17}/>} label="Leads" value={String(leads.length)} foot={"Limit: " + (activePlan?.max_leads ?? "—")}/>
            <Stat icon={<ShieldCheck size={17}/>} label="Active staff" value={String(staff.filter(x => x.is_active).length)} foot={"Limit: " + (activePlan?.max_staff ?? "—")}/>
          </div>
          {subscription?.current_period_end && <p className="sub">Current billing period ends {new Date(subscription.current_period_end).toLocaleDateString()}.{subscription.cancel_at_period_end ? " Cancellation is scheduled at period end." : ""}</p>}
          {subscription?.status === "past_due" && <div className="alert error">Your subscription payment needs attention. Use Manage billing to update your payment method.</div>}
        </div>
        <div className="page-card">
          <h2 className="section-title">Available plans</h2>
          <p className="sub">Plan limits are enforced by the database for new customer, lead and staff records. Paid plan prices will appear here once NexaCRM billing is configured.</p>
          <div className="plan-grid">{billingPlans.map(plan => <div className="plan-card" key={plan.id}>
            <div className="eyebrow">{plan.code === subscription?.billing_plans?.code ? "Current plan" : plan.is_free ? "Free tier" : "Upgrade"}</div>
            <h3>{plan.name}</h3><p className="sub">{plan.description}</p>
            <div className="plan-price">{plan.is_free ? "Free" : plan.monthly_amount_minor == null ? "Pricing pending" : new Intl.NumberFormat(undefined,{style:"currency",currency:plan.currency}).format(plan.monthly_amount_minor/100) + " / month"}</div>
            <ul className="plan-limits"><li>{plan.max_staff} staff members</li><li>{plan.max_customers.toLocaleString()} customers</li><li>{plan.max_leads.toLocaleString()} leads</li><li>{plan.monthly_message_limit.toLocaleString()} messages / month</li><li>{plan.max_automations} automations</li></ul>
            {!plan.is_free && canManageBilling && <div className="plan-actions"><button className="btn" disabled={saving || plan.monthly_amount_minor == null} onClick={() => startSubscriptionCheckout(plan.code,"month")}>Monthly</button><button className="btn secondary" disabled={saving || plan.yearly_amount_minor == null} onClick={() => startSubscriptionCheckout(plan.code,"year")}>Yearly</button></div>}
          </div>)}</div>
        </div>
      </div>}
      {tab === "Settings" && <div className="settings-stack">
        <div className="page-card">
          <h2 className="section-title">Workspace settings</h2>
          <p className="sub" style={{ marginBottom: 16 }}>Choose the main currency used for new invoices, customer values and sales pipeline figures. Existing invoices keep their saved currency.</p>
          <div className="field" style={{ maxWidth: 360 }}><label htmlFor="workspace-currency">Workspace currency</label>
            <select id="workspace-currency" value={currency} disabled={saving} onChange={e => saveWorkspaceCurrency(e.target.value)}>
              <option value="NGN">NGN — Nigerian naira</option><option value="USD">USD — US dollar</option><option value="GBP">GBP — British pound</option><option value="EUR">EUR — Euro</option><option value="GHS">GHS — Ghanaian cedi</option><option value="KES">KES — Kenyan shilling</option><option value="ZAR">ZAR — South African rand</option><option value="CAD">CAD — Canadian dollar</option><option value="AUD">AUD — Australian dollar</option><option value="INR">INR — Indian rupee</option>
            </select>
          </div><p className="sub">Current setting: <strong>{currency}</strong></p>
        </div>
        <div className="page-card">
          <div className="integration-heading"><div><h2 className="section-title">Business provider connections</h2><p className="sub">Each business connects its own provider accounts. Credentials are encrypted in Supabase Vault and are never displayed after saving.</p></div><button className="btn secondary" onClick={refreshIntegrationStatus} disabled={saving}>Refresh status</button></div>
          <div className="integration-grid">
            <section className="integration-card">
              <div className="integration-title"><h3>Email — Resend</h3><span className={"pill " + (integrationConnected("email_resend") ? "green" : "gray")}>{integrationConnected("email_resend") ? "Connected" : "Not connected"}</span></div>
              <p className="sub">Use your business's Resend API key and a sender address verified in Resend.</p>
              <form onSubmit={e => { e.preventDefault(); void saveIntegration("email_resend", emailIntegration); }}>
                <div className="field"><label>Resend API key</label><input type="password" autoComplete="new-password" required value={emailIntegration.secret} onChange={e => setEmailIntegration({ ...emailIntegration, secret: e.target.value })} placeholder="re_…"/></div>
                <div className="field"><label>Verified sender email</label><input type="email" required value={emailIntegration.from_email} onChange={e => setEmailIntegration({ ...emailIntegration, from_email: e.target.value })} placeholder="team@yourdomain.com"/></div>
                <button className="btn" disabled={saving || !emailIntegration.secret || !emailIntegration.from_email}>{saving ? "Saving…" : "Save email connection"}</button>
              </form>{integrationConnected("email_resend") && <button className="btn secondary" disabled={saving} onClick={() => disconnectIntegration("email_resend")}>Disconnect email</button>}
            </section>
            <section className="integration-card">
              <div className="integration-title"><h3>WhatsApp Business Cloud</h3><span className={"pill " + (integrationConnected("whatsapp_cloud") ? "green" : "gray")}>{integrationConnected("whatsapp_cloud") ? "Connected" : "Not connected"}</span></div>
              <p className="sub">Connect the Meta access token and Phone Number ID belonging to this business.</p>
              <form onSubmit={e => { e.preventDefault(); void saveIntegration("whatsapp_cloud", whatsappIntegration); }}>
                <div className="field"><label>Meta access token</label><input type="password" autoComplete="new-password" required value={whatsappIntegration.secret} onChange={e => setWhatsappIntegration({ ...whatsappIntegration, secret: e.target.value })} placeholder="Business access token"/></div>
                <div className="field"><label>WhatsApp Phone Number ID</label><input required value={whatsappIntegration.phone_number_id} onChange={e => setWhatsappIntegration({ ...whatsappIntegration, phone_number_id: e.target.value })} placeholder="Numeric Meta Phone Number ID"/></div>
                <div className="form-row"><div className="field"><label>Display number (optional)</label><input value={whatsappIntegration.display_phone_number} onChange={e => setWhatsappIntegration({ ...whatsappIntegration, display_phone_number: e.target.value })} placeholder="+234…"/></div><div className="field"><label>Graph API version</label><input required value={whatsappIntegration.graph_version} onChange={e => setWhatsappIntegration({ ...whatsappIntegration, graph_version: e.target.value })}/></div></div>
                <button className="btn" disabled={saving || !whatsappIntegration.secret || !whatsappIntegration.phone_number_id}>{saving ? "Saving…" : "Save WhatsApp connection"}</button>
              </form>{integrationConnected("whatsapp_cloud") && <button className="btn secondary" disabled={saving} onClick={() => disconnectIntegration("whatsapp_cloud")}>Disconnect WhatsApp</button>}
            </section>
            <section className="integration-card">
              <div className="integration-title"><h3>Optional built-in checkout — Paystack</h3><span className={"pill " + (integrationConnected("paystack") ? "green" : "gray")}>{integrationConnected("paystack") ? "Connected" : "Not connected"}</span></div>
              <p className="sub">Paystack is one optional built-in checkout connection, not a requirement. Businesses can use any payment provider by adding its checkout link to an invoice and recording received payments under that provider’s name. Automated verification requires a dedicated NexaCRM integration.</p>
              <form onSubmit={e => { e.preventDefault(); void saveIntegration("paystack", paystackIntegration); }}>
                <div className="field"><label>Paystack secret key</label><input type="password" autoComplete="new-password" required value={paystackIntegration.secret} onChange={e => setPaystackIntegration({ secret: e.target.value })} placeholder="sk_test_… or sk_live_…"/></div>
                <button className="btn" disabled={saving || !paystackIntegration.secret}>{saving ? "Saving…" : "Save Paystack connection"}</button>
              </form>{integrationConnected("paystack") && <button className="btn secondary" disabled={saving} onClick={() => disconnectIntegration("paystack")}>Disconnect Paystack</button>}
            </section>
            <section className="integration-card">
              <div className="integration-title"><h3>Optional built-in checkout — Flutterwave</h3><span className={"pill " + (integrationConnected("flutterwave") ? "green" : "gray")}>{integrationConnected("flutterwave") ? "Connected" : "Not connected"}</span></div>
              <p className="sub">Connect this business’s Flutterwave secret key. NexaCRM verifies completed transactions against the invoice before recording payment. Supported currencies depend on the merchant account and Flutterwave availability.</p>
              <form onSubmit={e => { e.preventDefault(); void saveIntegration("flutterwave", flutterwaveIntegration); }}>
                <div className="field"><label>Flutterwave secret key</label><input type="password" autoComplete="new-password" required value={flutterwaveIntegration.secret} onChange={e => setFlutterwaveIntegration({ secret: e.target.value })} placeholder="FLWSECK_TEST-…-X or FLWSECK-…-X"/></div>
                <button className="btn" disabled={saving || !flutterwaveIntegration.secret}>{saving ? "Saving…" : "Save Flutterwave connection"}</button>
              </form>{integrationConnected("flutterwave") && <button className="btn secondary" disabled={saving} onClick={() => disconnectIntegration("flutterwave")}>Disconnect Flutterwave</button>}
            <section className="integration-card">
              <div className="integration-title"><h3>Optional built-in checkout — Stripe</h3><span className={"pill " + (integrationConnected("stripe") ? "green" : "gray")}>{integrationConnected("stripe") ? "Connected" : "Not connected"}</span></div>
              <p className="sub">Connect this business’s Stripe secret key and webhook signing secret. Credentials are stored in the workspace vault.</p>
              <form onSubmit={e => { e.preventDefault(); void saveIntegration("stripe", stripeIntegration); }}>
                <div className="field"><label>Stripe secret key</label><input type="password" autoComplete="new-password" required value={stripeIntegration.secret} onChange={e => setStripeIntegration(v => ({ ...v, secret: e.target.value }))} placeholder="sk_test_… or sk_live_…"/></div>
                <div className="field"><label>Webhook signing secret</label><input type="password" autoComplete="new-password" required value={stripeIntegration.webhook_secret} onChange={e => setStripeIntegration(v => ({ ...v, webhook_secret: e.target.value }))} placeholder="whsec_…"/></div>
                <p className="sub">Webhook endpoint: /functions/v1/stripe-webhook. Subscribe to checkout.session.completed and checkout.session.async_payment_succeeded.</p>
                <button className="btn" disabled={saving || !stripeIntegration.secret || !stripeIntegration.webhook_secret}>{saving ? "Saving…" : "Save Stripe connection"}</button>
              </form>{integrationConnected("stripe") && <button className="btn secondary" disabled={saving} onClick={() => disconnectIntegration("stripe")}>Disconnect Stripe</button>}
            </section>
            </section>
          </div>
        </div>
      </div>}
      {tab === "Reports" && <><section className="stats"><Stat label="Customer records" value={String(customers.length)} foot="All saved customers"/><Stat label="Customer value" value={formatMoney(customerValue)} foot={"Customer values in " + currency}/><Stat label="Pipeline value" value={formatMoney(pipelineValue)} foot={"Open opportunities in " + currency}/><Stat label="Tasks completed" value={String(tasks.filter(t => t.status === "done").length)} foot={"Of " + tasks.length + " tasks"}/></section><div className="content-grid"><section className="card"><h2 className="section-title">Pipeline by stage</h2>{stages.map(s => <div key={s} style={{ marginBottom: 15 }}><div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span>{nice(s)}</span><b>{leads.filter(l => l.stage === s).length} leads</b></div><div className="bar"><span style={{ width: (leads.length ? leads.filter(l => l.stage === s).length / leads.length * 100 : 0) + "%" }}/></div></div>)}</section><section className="card"><h2 className="section-title">Customer status</h2>{(["active", "prospect", "inactive"] as const).map(s => <div className="activity" key={s}><div className="dot"/><div style={{ flex: 1 }}>{nice(s)}<small>{customers.filter(c => c.status === s).length} customers</small></div><b>{customers.length ? Math.round(customers.filter(c => c.status === s).length / customers.length * 100) : 0}%</b></div>)}</section></div></>}
      </>}
    </main>
    {modal && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setModal(null); }}><form className="modal" onSubmit={modal === "invite" ? sendInvite : modal === "invoice" ? createInvoice : modal === "payment" ? recordPayment : saveRecord}><div className="modal-head"><h2>{modal === "customer" ? "Add customer" : modal === "lead" ? "Add sales lead" : modal === "invite" ? "Invite a teammate" : modal === "invoice" ? "Create invoice" : modal === "payment" ? "Record payment" : "Create task"}</h2><button type="button" className="close" onClick={() => setModal(null)}><X/></button></div>
      {modal === "invoice" ? <><div className="field"><label>Customer</label><select required value={invoiceForm.customer_id} onChange={e => setInvoiceForm({ ...invoiceForm, customer_id: e.target.value })}><option value="">Choose a customer</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}{c.company ? " · " + c.company : ""}</option>)}</select></div><div className="field"><label>Amount ({currency})</label><input required type="number" min="1" step="0.01" value={invoiceForm.amount} onChange={e => setInvoiceForm({ ...invoiceForm, amount: e.target.value })} placeholder="0.00"/></div><div className="field"><label>Due date</label><input type="date" value={invoiceForm.due_date} onChange={e => setInvoiceForm({ ...invoiceForm, due_date: e.target.value })}/></div><div className="field"><label>External payment link (optional)</label><input type="url" value={invoiceForm.payment_url} onChange={e => setInvoiceForm({ ...invoiceForm, payment_url: e.target.value })} placeholder="https://checkout.your-provider.com/…"/><p className="sub">Paste a checkout or payment link created in any provider dashboard. NexaCRM opens it for the customer; your team records the payment unless an automated integration is connected.</p></div></> : modal === "payment" ? <><div className="field"><label>Payment amount ({invoices.find(inv => inv.id === paymentForm.invoice_id)?.currency || currency})</label><input required type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={e => setPaymentForm({ ...paymentForm, amount: e.target.value })}/></div><div className="field"><label>Payment provider or method</label><input required maxLength={64} value={paymentForm.provider} onChange={e => setPaymentForm({ ...paymentForm, provider: e.target.value })} placeholder="e.g. Flutterwave, Stripe, bank transfer, cash"/></div><div className="field"><label>Payment reference (optional)</label><input value={paymentForm.reference} onChange={e => setPaymentForm({ ...paymentForm, reference: e.target.value })} placeholder="Transaction or transfer reference"/></div><p className="sub">Record a payment received through any provider or method. This entry does not itself charge a card or verify the provider transaction.</p></> : modal === "invite" ? <><div className="field"><label>Full name</label><input value={inviteForm.name} onChange={e => setInviteForm({ ...inviteForm, name: e.target.value })} placeholder="Teammate name"/></div><div className="field"><label>Email address</label><input required type="email" value={inviteForm.email} onChange={e => setInviteForm({ ...inviteForm, email: e.target.value })} placeholder="name@company.com"/></div><div className="field"><label>Staff role</label><select value={inviteForm.role} onChange={e => setInviteForm({ ...inviteForm, role: e.target.value })}><option value="sales_agent">Sales Agent</option><option value="sales_manager">Sales Manager</option><option value="accountant">Accountant</option><option value="support_agent">Support Agent</option>{profile?.role === "super_admin" && <option value="admin">Admin</option>}</select></div><p className="sub" style={{ fontSize: 11, lineHeight: 1.6 }}>The invitation email lets your teammate finish setting up their account. They will join this workspace with the role selected above.</p></> : modal === "task" ? <><div className="field"><label>Task title</label><input required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="What needs to be done?"/></div><div className="field"><label>Due date</label><input type="date" value={form.due} onChange={e => setForm({ ...form, due: e.target.value })}/></div></> : <><div className="form-row"><div className="field"><label>Contact name</label><input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Full name"/></div><div className="field"><label>Company</label><input value={form.company} onChange={e => setForm({ ...form, company: e.target.value })} placeholder="Company name"/></div></div>{modal === "customer" && <><div className="field"><label>Email address</label><input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="name@company.com"/></div><div className="field"><label>Phone number (include country code for WhatsApp)</label><input type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+234 800 000 0000"/></div><label className="check-row"><input type="checkbox" checked={form.whatsapp_opt_in} onChange={e => setForm({ ...form, whatsapp_opt_in: e.target.checked })}/> Customer has explicitly agreed to receive WhatsApp messages</label></>}<div className="field"><label>{modal === "lead" ? "Deal value (" + currency + ")" : "Customer value (" + currency + ")"}</label><input type="number" min="0" value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} placeholder="0"/></div></>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}><button type="button" className="btn secondary" onClick={() => setModal(null)}>Cancel</button><button className="btn" disabled={saving}>{saving ? (modal === "invite" ? "Sending…" : "Saving…") : modal === "invite" ? "Send invitation" : modal === "invoice" ? "Create invoice" : modal === "payment" ? "Record payment" : "Save"}</button></div></form></div>}
  </div>;
}

function Stat({ icon, label, value, foot }: { icon?: React.ReactNode; label: string; value: string; foot: string }) {
  return <div className="card"><div className="stat-head"><span>{label}</span><span style={{ color: "#5680ed" }}>{icon}</span></div><div className="stat-value">{value}</div><div className="stat-foot">{foot}</div></div>;
}
function CustomerTable({ customers, onToggleConsent, currency }: { customers: Customer[]; onToggleConsent: (customer: Customer) => void; currency: string }) {
  return <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Company</th><th>Status</th><th>WhatsApp consent</th><th>Value</th></tr></thead><tbody>{customers.map(c => <tr key={c.id}><td><div className="person">{c.name}</div><div className="sub">{c.email || "—"}</div></td><td>{c.company || "—"}</td><td><span className={"pill " + (c.status === "active" ? "green" : c.status === "inactive" ? "gray" : "orange")}>{nice(c.status)}</span></td><td><label className="check-row"><input type="checkbox" checked={!!c.whatsapp_opt_in} onChange={() => onToggleConsent(c)}/>{c.whatsapp_opt_in ? "Opted in" : "Not opted in"}</label></td><td>{money(c.lifetime_value, c.currency || currency)}</td></tr>)}</tbody></table>{!customers.length && <div className="empty">No customers yet. Add your first customer to begin.</div>}</div>;
}
function TaskList({ tasks, toggle }: { tasks: Task[]; toggle: (task: Task) => void }) {
  return <div>{tasks.map(t => <div className={"task " + (t.status === "done" ? "done" : "")} key={t.id}><label><input type="checkbox" checked={t.status === "done"} onChange={() => toggle(t)}/><span>{t.title}</span></label><small style={{ color: "#8995a9" }}>{t.due_at ? new Date(t.due_at).toLocaleDateString() : "No due date"}</small></div>)}{!tasks.length && <div className="empty">No tasks yet. Add a task to get started.</div>}</div>;
}
