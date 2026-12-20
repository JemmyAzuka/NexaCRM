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
