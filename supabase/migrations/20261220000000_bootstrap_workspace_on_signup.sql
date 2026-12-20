-- Create a workspace and first admin profile for each new NexaCRM signup.
-- The initial role is assigned server-side; user-editable metadata never controls roles.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to supabase_auth_admin;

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
drop trigger if exists on_nexacrm_auth_user_created on auth.users;
create trigger on_nexacrm_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_nexacrm_user();
