-- NexaCRM initial PostgreSQL schema (Supabase compatible)
create extension if not exists pgcrypto;

create type public.member_role as enum ('super_admin','admin','sales_manager','sales_agent','accountant','support_agent');
create type public.customer_status as enum ('active','prospect','inactive');
create type public.lead_stage as enum ('new','qualified','proposal','negotiation','won','lost');
create type public.task_status as enum ('open','in_progress','done');

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  currency text not null default 'NGN',
  created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete set null,
  full_name text not null default '',
  role public.member_role not null default 'sales_agent',
  created_at timestamptz not null default now()
);
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_id uuid references public.profiles(id) on delete set null,
  name text not null,
  company text not null default '',
  email text,
  phone text,
  status public.customer_status not null default 'prospect',
  lifetime_value numeric(14,2) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  owner_id uuid references public.profiles(id) on delete set null,
  contact_name text not null,
  company text not null default '',
  value numeric(14,2) not null default 0,
  stage public.lead_stage not null default 'new',
  expected_close_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  assigned_to uuid references public.profiles(id) on delete set null,
  customer_id uuid references public.customers(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  title text not null,
  description text,
  due_at timestamptz,
  status public.task_status not null default 'open',
  created_at timestamptz not null default now()
);
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  invoice_number text not null,
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null default 'NGN',
  status text not null default 'draft' check (status in ('draft','sent','paid','overdue','void')),
  due_date date,
  created_at timestamptz not null default now(),
  unique(workspace_id, invoice_number)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  provider text,
  provider_reference text,
  status text not null default 'pending',
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Workspace-aware access helpers live outside the exposed public API schema.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, supabase_auth_admin;

create or replace function private.current_workspace_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.workspace_id from public.profiles p where p.id = (select auth.uid()) limit 1
$$;

create or replace function private.current_member_role()
returns public.member_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) limit 1
$$;

create or replace function private.can_manage_finance()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_member_role() in ('super_admin','admin','accountant'), false)
$$;

revoke all on function private.current_workspace_id() from public, anon;
revoke all on function private.current_member_role() from public, anon;
revoke all on function private.can_manage_finance() from public, anon;
grant execute on function private.current_workspace_id() to authenticated;
grant execute on function private.current_member_role() to authenticated;
grant execute on function private.can_manage_finance() to authenticated;

-- Tenant membership is always derived from the signed-in user's database profile.
drop policy if exists workspaces_read_own on public.workspaces;
create policy workspaces_read_own on public.workspaces
  for select to authenticated
  using (id = (select private.current_workspace_id()));

drop policy if exists profiles_read_workspace on public.profiles;
create policy profiles_read_workspace on public.profiles
  for select to authenticated
  using (workspace_id = (select private.current_workspace_id()));

drop policy if exists customers_read_workspace on public.customers;
drop policy if exists customers_insert_workspace on public.customers;
drop policy if exists customers_update_workspace on public.customers;
drop policy if exists customers_delete_workspace on public.customers;
create policy customers_read_workspace on public.customers
  for select to authenticated using (workspace_id = (select private.current_workspace_id()));
create policy customers_insert_workspace on public.customers
  for insert to authenticated with check (workspace_id = (select private.current_workspace_id()));
create policy customers_update_workspace on public.customers
  for update to authenticated using (workspace_id = (select private.current_workspace_id()))
  with check (workspace_id = (select private.current_workspace_id()));
create policy customers_delete_workspace on public.customers
  for delete to authenticated using (workspace_id = (select private.current_workspace_id()));

drop policy if exists leads_read_workspace on public.leads;
drop policy if exists leads_insert_workspace on public.leads;
drop policy if exists leads_update_workspace on public.leads;
drop policy if exists leads_delete_workspace on public.leads;
create policy leads_read_workspace on public.leads
  for select to authenticated using (workspace_id = (select private.current_workspace_id()));
create policy leads_insert_workspace on public.leads
  for insert to authenticated with check (workspace_id = (select private.current_workspace_id()));
create policy leads_update_workspace on public.leads
  for update to authenticated using (workspace_id = (select private.current_workspace_id()))
  with check (workspace_id = (select private.current_workspace_id()));
create policy leads_delete_workspace on public.leads
  for delete to authenticated using (workspace_id = (select private.current_workspace_id()));

drop policy if exists tasks_read_workspace on public.tasks;
drop policy if exists tasks_insert_workspace on public.tasks;
drop policy if exists tasks_update_workspace on public.tasks;
drop policy if exists tasks_delete_workspace on public.tasks;
create policy tasks_read_workspace on public.tasks
  for select to authenticated using (workspace_id = (select private.current_workspace_id()));
create policy tasks_insert_workspace on public.tasks
  for insert to authenticated with check (workspace_id = (select private.current_workspace_id()));
create policy tasks_update_workspace on public.tasks
  for update to authenticated using (workspace_id = (select private.current_workspace_id()))
  with check (workspace_id = (select private.current_workspace_id()));
create policy tasks_delete_workspace on public.tasks
  for delete to authenticated using (workspace_id = (select private.current_workspace_id()));

drop policy if exists invoices_read_workspace on public.invoices;
drop policy if exists invoices_manage_finance on public.invoices;
create policy invoices_read_workspace on public.invoices
  for select to authenticated using (workspace_id = (select private.current_workspace_id()));
create policy invoices_manage_finance on public.invoices
  for all to authenticated
  using (workspace_id = (select private.current_workspace_id()) and (select private.can_manage_finance()))
  with check (workspace_id = (select private.current_workspace_id()) and (select private.can_manage_finance()));

drop policy if exists payments_read_workspace on public.payments;
drop policy if exists payments_manage_finance on public.payments;
create policy payments_read_workspace on public.payments
  for select to authenticated using (workspace_id = (select private.current_workspace_id()));
create policy payments_manage_finance on public.payments
  for all to authenticated
  using (workspace_id = (select private.current_workspace_id()) and (select private.can_manage_finance()))
  with check (workspace_id = (select private.current_workspace_id()) and (select private.can_manage_finance()));

drop policy if exists activity_read_workspace on public.activity_log;
drop policy if exists activity_insert_workspace on public.activity_log;
create policy activity_read_workspace on public.activity_log
  for select to authenticated using (workspace_id = (select private.current_workspace_id()));
create policy activity_insert_workspace on public.activity_log
  for insert to authenticated
  with check (workspace_id = (select private.current_workspace_id()) and actor_id = (select auth.uid()));

grant usage on schema public to authenticated;
grant select on public.workspaces, public.profiles to authenticated;
grant select, insert, update, delete on public.customers, public.leads, public.tasks to authenticated;
grant select, insert on public.activity_log to authenticated;
grant select, insert, update, delete on public.invoices, public.payments to authenticated;

-- Signup creates a workspace and initial admin. The role is never read from client metadata.
create or replace function private.handle_new_nexacrm_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_workspace_id uuid;
  person_name text;
  workspace_name text;
begin
  person_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, 'New user'), '@', 1));
  workspace_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'workspace_name'), ''), person_name || '''s workspace');

  insert into public.workspaces (name, currency)
  values (workspace_name, 'NGN')
  returning id into new_workspace_id;

  insert into public.profiles (id, workspace_id, full_name, role)
  values (new.id, new_workspace_id, person_name, 'admin');

  return new;
end;
$$;
revoke all on function private.handle_new_nexacrm_user() from public, anon, authenticated;
grant execute on function private.handle_new_nexacrm_user() to supabase_auth_admin;
drop trigger if exists on_nexacrm_auth_user_created on auth.users;
create trigger on_nexacrm_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_nexacrm_user();

-- Never expose the legacy workspace-creation RPC that assigned elevated roles.
do $$
begin
  if to_regprocedure('public.create_workspace(text)') is not null then
    revoke all on function public.create_workspace(text) from public, anon, authenticated;
  end if;
end
$$;


-- Staff invitations and role administration.
-- Staff invitations, role administration and workspace account suspension.
alter table public.profiles add column if not exists is_active boolean not null default true;

create table if not exists public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role public.member_role not null,
  invited_by uuid not null references public.profiles(id) on delete restrict,
  invited_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  constraint workspace_invitations_email_lower check (email = lower(trim(email))),
  constraint workspace_invitations_no_super_admin check (role <> 'super_admin')
);
create unique index if not exists workspace_invitations_pending_email_idx
  on public.workspace_invitations (workspace_id, email) where invited_user_id is null;
create index if not exists workspace_invitations_workspace_created_idx
  on public.workspace_invitations (workspace_id, created_at desc);

alter table public.workspace_invitations enable row level security;
drop policy if exists workspace_invitations_admin_read on public.workspace_invitations;
create policy workspace_invitations_admin_read on public.workspace_invitations
  for select to authenticated
  using (workspace_id = (select private.current_workspace_id())
    and (select private.current_member_role()) in ('super_admin','admin'));
grant select on public.workspace_invitations to authenticated;
revoke insert, update, delete on public.workspace_invitations from anon, authenticated;

create or replace function private.current_workspace_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select p.workspace_id from public.profiles p
  where p.id = (select auth.uid()) and p.is_active = true limit 1
$$;

create or replace function private.current_member_role()
returns public.member_role language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p
  where p.id = (select auth.uid()) and p.is_active = true limit 1
$$;

create or replace function private.handle_new_nexacrm_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  new_workspace_id uuid;
  person_name text;
  workspace_name text;
  invited_role public.member_role;
  invitation_id uuid;
begin
  person_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'New user'), '@', 1));

  -- A pending invitation is the only way a new account can join an existing workspace.
  select i.id, i.workspace_id, i.role
    into invitation_id, new_workspace_id, invited_role
  from public.workspace_invitations i
  where i.email = lower(trim(coalesce(new.email, '')))
    and i.invited_user_id is null and i.expires_at > now()
  order by i.created_at desc limit 1 for update;

  if invitation_id is not null then
    update public.workspace_invitations set invited_user_id = new.id where id = invitation_id;
    insert into public.profiles (id, workspace_id, full_name, role, is_active)
    values (new.id, new_workspace_id, person_name, invited_role, true);
    return new;
  end if;

  -- Ordinary sign-up creates a separate workspace and its first administrator.
  workspace_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'workspace_name'), ''),
    person_name || '''s workspace');
  insert into public.workspaces (name, currency) values (workspace_name, 'NGN')
    returning id into new_workspace_id;
  insert into public.profiles (id, workspace_id, full_name, role, is_active)
    values (new.id, new_workspace_id, person_name, 'admin', true);
  return new;
end;
$$;

create or replace function public.change_workspace_member_role(
  target_member_id uuid, new_role public.member_role
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  caller_role public.member_role;
  caller_workspace uuid;
  target_role public.member_role;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  caller_role := private.current_member_role();
  caller_workspace := private.current_workspace_id();
  if caller_role not in ('super_admin','admin') or caller_workspace is null then
    raise exception 'Only workspace administrators can change staff roles';
  end if;
  if target_member_id = auth.uid() then raise exception 'You cannot change your own role'; end if;
  if new_role = 'super_admin' then raise exception 'Super Admin cannot be assigned from the staff screen'; end if;
  if new_role = 'admin' and caller_role <> 'super_admin' then
    raise exception 'Only a Super Admin can assign the Admin role';
  end if;
  select p.role into target_role from public.profiles p
    where p.id = target_member_id and p.workspace_id = caller_workspace and p.is_active = true
    for update;
  if not found then raise exception 'Staff member not found in this workspace'; end if;
  if target_role = 'super_admin' then raise exception 'Super Admin role cannot be changed here'; end if;
  update public.profiles set role = new_role
    where id = target_member_id and workspace_id = caller_workspace;
end;
$$;

create or replace function public.set_workspace_member_active(
  target_member_id uuid, make_active boolean
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  caller_role public.member_role;
  caller_workspace uuid;
  target_role public.member_role;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  caller_role := private.current_member_role();
  caller_workspace := private.current_workspace_id();
  if caller_role not in ('super_admin','admin') or caller_workspace is null then
    raise exception 'Only workspace administrators can manage staff access';
  end if;
  if target_member_id = auth.uid() then raise exception 'You cannot deactivate your own account'; end if;
  select p.role into target_role from public.profiles p
    where p.id = target_member_id and p.workspace_id = caller_workspace for update;
  if not found then raise exception 'Staff member not found in this workspace'; end if;
  if target_role = 'super_admin' then raise exception 'Super Admin access cannot be changed here'; end if;
  update public.profiles set is_active = make_active
    where id = target_member_id and workspace_id = caller_workspace;
end;
$$;

revoke all on function public.change_workspace_member_role(uuid, public.member_role) from public, anon;
revoke all on function public.set_workspace_member_active(uuid, boolean) from public, anon;
grant execute on function public.change_workspace_member_role(uuid, public.member_role) to authenticated;
grant execute on function public.set_workspace_member_active(uuid, boolean) to authenticated;
