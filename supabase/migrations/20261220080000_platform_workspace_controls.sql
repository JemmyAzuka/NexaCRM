alter table public.workspaces
  add column if not exists status text not null default 'active',
  add column if not exists suspended_at timestamptz,
  add column if not exists suspension_reason text;
do $constraints$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.workspaces'::regclass and conname='workspaces_status_check') then
    alter table public.workspaces add constraint workspaces_status_check check (status in ('active','suspended'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.workspaces'::regclass and conname='workspaces_suspension_reason_length') then
    alter table public.workspaces add constraint workspaces_suspension_reason_length check (suspension_reason is null or char_length(suspension_reason) <= 500);
  end if;
end;
$constraints$;
create or replace function private.current_workspace_id()
returns uuid language sql stable security definer set search_path = ''
as $function$
  select p.workspace_id from public.profiles p
  join public.workspaces w on w.id = p.workspace_id and w.status = 'active'
  where p.id = (select auth.uid()) and p.is_active = true limit 1
$function$;
revoke all on function private.current_workspace_id() from public, anon;
grant execute on function private.current_workspace_id() to authenticated, service_role;
create index if not exists workspaces_status_created_at_idx on public.workspaces(status, created_at desc);

create or replace function public.platform_admin_update_workspace(
  target_workspace_id uuid, actor_user_id uuid, new_workspace_status text default null,
  new_suspension_reason text default null, new_plan_id uuid default null,
  new_subscription_status text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  before_workspace public.workspaces%rowtype;
  after_workspace public.workspaces%rowtype;
  before_subscription public.workspace_subscriptions%rowtype;
  after_subscription public.workspace_subscriptions%rowtype;
  target_plan public.billing_plans%rowtype;
  changes jsonb := '{}'::jsonb;
begin
  if current_setting('request.jwt.claim.role', true) <> 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
  if actor_user_id is null or not exists(select 1 from auth.users u where u.id=actor_user_id) then raise exception 'Valid platform operator required' using errcode='22023'; end if;
  select * into before_workspace from public.workspaces where id=target_workspace_id for update;
  if not found then raise exception 'Workspace not found' using errcode='P0002'; end if;
  select * into before_subscription from public.workspace_subscriptions where workspace_id=target_workspace_id for update;
  if new_workspace_status is not null then
    if new_workspace_status not in ('active','suspended') then raise exception 'Invalid workspace status' using errcode='22023'; end if;
    update public.workspaces set status=new_workspace_status,
      suspended_at=case when new_workspace_status='suspended' then coalesce(suspended_at,now()) else null end,
      suspension_reason=case when new_workspace_status='suspended' then nullif(left(coalesce(new_suspension_reason,''),500),'') else null end
    where id=target_workspace_id returning * into after_workspace;
    changes:=changes||jsonb_build_object('workspace_status',jsonb_build_object('before',before_workspace.status,'after',after_workspace.status),
      'suspension_reason',jsonb_build_object('before',before_workspace.suspension_reason,'after',after_workspace.suspension_reason));
  else after_workspace:=before_workspace; end if;
  if new_plan_id is not null or new_subscription_status is not null then
    if before_subscription.workspace_id is null then raise exception 'Workspace subscription not found' using errcode='P0002'; end if;
    if before_subscription.stripe_subscription_id is not null then raise exception 'This workspace has a Stripe-managed subscription. Change it through the billing provider instead of a manual override.' using errcode='55000'; end if;
    if new_plan_id is not null then select * into target_plan from public.billing_plans where id=new_plan_id and is_active=true; if not found then raise exception 'Active billing plan not found' using errcode='22023'; end if; end if;
    if new_subscription_status is not null and new_subscription_status not in ('active','trialing') then raise exception 'Manual subscription status must be active or trialing' using errcode='22023'; end if;
    update public.workspace_subscriptions set plan_id=coalesce(new_plan_id,plan_id),status=coalesce(new_subscription_status,status),
      billing_interval=case when new_plan_id is not null then null else billing_interval end,
      current_period_start=case when new_plan_id is not null then now() else current_period_start end,
      current_period_end=case when new_plan_id is not null then null else current_period_end end,
      canceled_at=null,cancel_at_period_end=false,updated_at=now()
    where workspace_id=target_workspace_id returning * into after_subscription;
    changes:=changes||jsonb_build_object('subscription',jsonb_build_object('before_plan_id',before_subscription.plan_id,'after_plan_id',after_subscription.plan_id,
      'before_status',before_subscription.status,'after_status',after_subscription.status));
  else after_subscription:=before_subscription; end if;
  insert into public.platform_admin_audit_log(actor_user_id,action,target_type,target_id,details)
  values(actor_user_id,case when new_workspace_status is not null and new_plan_id is not null then 'workspace.updated'
    when new_workspace_status='suspended' then 'workspace.suspended' when new_workspace_status='active' then 'workspace.reactivated'
    when new_plan_id is not null or new_subscription_status is not null then 'subscription.overridden' else 'workspace.updated' end,
    'workspace',target_workspace_id::text,changes);
  return jsonb_build_object('workspace',jsonb_build_object('id',after_workspace.id,'status',after_workspace.status,'suspended_at',after_workspace.suspended_at,'suspension_reason',after_workspace.suspension_reason),
    'subscription',jsonb_build_object('plan_id',after_subscription.plan_id,'status',after_subscription.status));
end;
$function$;
revoke all on function public.platform_admin_update_workspace(uuid,uuid,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.platform_admin_update_workspace(uuid,uuid,text,text,uuid,text) to service_role;
create or replace function public.get_my_workspace_access_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'status', w.status,
    'suspension_reason', w.suspension_reason,
    'workspace_name', w.name
  )
  from public.profiles p
  join public.workspaces w on w.id = p.workspace_id
  where p.id = (select auth.uid()) and p.is_active = true
  limit 1
$function$;
revoke all on function public.get_my_workspace_access_status() from public, anon;
grant execute on function public.get_my_workspace_access_status() to authenticated;
