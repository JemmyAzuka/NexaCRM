create table if not exists private.workspace_integrations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('email_resend','whatsapp_cloud','paystack')),
  secret_id uuid not null,
  config jsonb not null default '{}'::jsonb,
  connected_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, provider),
  unique (secret_id)
);
create index if not exists workspace_integrations_connected_by_idx on private.workspace_integrations(connected_by);
alter table private.workspace_integrations enable row level security;
create policy workspace_integrations_service_role_access on private.workspace_integrations for all to service_role using (true) with check (true);
revoke all on private.workspace_integrations from public, anon, authenticated;
grant all on private.workspace_integrations to service_role;

create or replace function public.set_workspace_integration_secret(p_workspace_id uuid,p_provider text,p_secret text,p_config jsonb,p_connected_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_secret_id uuid; v_name text;
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 if p_provider not in ('email_resend','whatsapp_cloud','paystack') then raise exception 'Unsupported integration provider'; end if;
 if p_secret is null or length(trim(p_secret)) < 8 then raise exception 'Provider credential is invalid'; end if;
 if not exists (select 1 from public.workspaces w where w.id=p_workspace_id) then raise exception 'Workspace not found'; end if;
 v_name := 'nexacrm_' || p_workspace_id::text || '_' || p_provider;
 select wi.secret_id into v_secret_id from private.workspace_integrations wi where wi.workspace_id=p_workspace_id and wi.provider=p_provider for update;
 if v_secret_id is null then
  v_secret_id := vault.create_secret(p_secret,v_name,'NexaCRM tenant integration credential',null);
  insert into private.workspace_integrations(workspace_id,provider,secret_id,config,connected_by)
  values(p_workspace_id,p_provider,v_secret_id,coalesce(p_config,'{}'::jsonb),p_connected_by)
  on conflict(workspace_id,provider) do update set secret_id=excluded.secret_id,config=excluded.config,connected_by=excluded.connected_by,updated_at=now();
 else
  perform vault.update_secret(v_secret_id,p_secret,v_name,'NexaCRM tenant integration credential',null);
  update private.workspace_integrations set config=coalesce(p_config,'{}'::jsonb),connected_by=p_connected_by,updated_at=now()
  where workspace_id=p_workspace_id and provider=p_provider;
 end if;
end; $$;

create or replace function public.get_workspace_integration_secret(p_workspace_id uuid,p_provider text)
returns table(provider_secret text,provider_config jsonb)
language plpgsql security definer set search_path = '' as $$
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 return query select ds.decrypted_secret,wi.config from private.workspace_integrations wi
 join vault.decrypted_secrets ds on ds.id=wi.secret_id where wi.workspace_id=p_workspace_id and wi.provider=p_provider;
end; $$;

create or replace function public.list_workspace_integrations(p_workspace_id uuid)
returns table(provider text,config jsonb,connected_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 return query select wi.provider,wi.config,wi.updated_at from private.workspace_integrations wi
 where wi.workspace_id=p_workspace_id order by wi.provider;
end; $$;

create or replace function public.delete_workspace_integration(p_workspace_id uuid,p_provider text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_secret_id uuid;
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 select wi.secret_id into v_secret_id from private.workspace_integrations wi
 where wi.workspace_id=p_workspace_id and wi.provider=p_provider;
 if v_secret_id is not null then
  delete from private.workspace_integrations where workspace_id=p_workspace_id and provider=p_provider;
  delete from vault.secrets where id=v_secret_id;
 end if;
end; $$;

revoke all on function public.set_workspace_integration_secret(uuid,text,text,jsonb,uuid) from public,anon,authenticated;
revoke all on function public.get_workspace_integration_secret(uuid,text) from public,anon,authenticated;
revoke all on function public.list_workspace_integrations(uuid) from public,anon,authenticated;
revoke all on function public.delete_workspace_integration(uuid,text) from public,anon,authenticated;
grant execute on function public.set_workspace_integration_secret(uuid,text,text,jsonb,uuid) to service_role;
grant execute on function public.get_workspace_integration_secret(uuid,text) to service_role;
grant execute on function public.list_workspace_integrations(uuid) to service_role;
grant execute on function public.delete_workspace_integration(uuid,text) to service_role;
