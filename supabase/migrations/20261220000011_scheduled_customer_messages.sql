create extension if not exists pg_net with schema extensions;

create table if not exists public.scheduled_messages (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 customer_id uuid not null references public.customers(id) on delete cascade,
 created_by uuid not null references public.profiles(id) on delete restrict,
 channel text not null check (channel in ('email','whatsapp')),
 message_type text not null default 'text' check (message_type in ('text','template')),
 subject text,
 body text not null default '',
 template_name text,
 language_code text,
 template_parameters jsonb not null default '[]'::jsonb check (jsonb_typeof(template_parameters)='array'),
 scheduled_at timestamptz not null,
 status text not null default 'pending' check (status in ('pending','processing','sent','failed','cancelled')),
 provider_reference text,
 error_message text,
 sent_at timestamptz,
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 constraint scheduled_messages_content_check check (
  (channel='email' and message_type='text' and length(trim(subject)) between 1 and 180 and length(trim(body)) between 1 and 20000)
  or (channel='whatsapp' and message_type='template' and template_name ~ '^[a-z0-9_]{1,512}$' and language_code ~ '^[a-z]{2,3}(_[A-Z]{2})?$' and jsonb_array_length(template_parameters)<=10)
 )
);
create index if not exists scheduled_messages_due_idx on public.scheduled_messages(scheduled_at) where status='pending';
create index if not exists scheduled_messages_workspace_idx on public.scheduled_messages(workspace_id,created_at desc);
alter table public.scheduled_messages enable row level security;
drop policy if exists scheduled_messages_read_workspace on public.scheduled_messages;
create policy scheduled_messages_read_workspace on public.scheduled_messages for select to authenticated using (workspace_id=(select private.current_workspace_id()));
drop policy if exists scheduled_messages_insert_workspace on public.scheduled_messages;
create policy scheduled_messages_insert_workspace on public.scheduled_messages for insert to authenticated with check (
 workspace_id=(select private.current_workspace_id()) and created_by=(select auth.uid()) and scheduled_at>now()
 and exists(select 1 from public.customers c where c.id=scheduled_messages.customer_id and c.workspace_id=scheduled_messages.workspace_id)
 and (channel<>'whatsapp' or exists(select 1 from public.customers c where c.id=scheduled_messages.customer_id and c.workspace_id=scheduled_messages.workspace_id and c.whatsapp_opt_in))
);
drop policy if exists scheduled_messages_delete_own_pending on public.scheduled_messages;
create policy scheduled_messages_delete_own_pending on public.scheduled_messages for delete to authenticated
 using (workspace_id=(select private.current_workspace_id()) and created_by=(select auth.uid()) and status='pending');
grant select,insert,delete on public.scheduled_messages to authenticated;

create or replace function public.claim_scheduled_messages(batch_limit integer default 25)
returns setof public.scheduled_messages language plpgsql security definer set search_path='' as $$
begin
 return query
 with candidates as (
  select sm.id from public.scheduled_messages sm where sm.status='pending' and sm.scheduled_at<=now()
  order by sm.scheduled_at for update skip locked limit least(greatest(coalesce(batch_limit,25),1),100)
 )
 update public.scheduled_messages sm set status='processing',updated_at=now()
 from candidates c where sm.id=c.id returning sm.*;
end;
$$;
revoke all on function public.claim_scheduled_messages(integer) from public,anon,authenticated;
grant execute on function public.claim_scheduled_messages(integer) to service_role;

create or replace function private.invoke_scheduled_message_worker()
returns void language plpgsql security definer set search_path='' as $$
declare project_url text; service_key text;
begin
 select decrypted_secret into project_url from vault.decrypted_secrets where name='nexacrm_project_url' limit 1;
 select decrypted_secret into service_key from vault.decrypted_secrets where name='nexacrm_service_role_key' limit 1;
 if project_url is null or service_key is null then return; end if;
 perform net.http_post(
  url:=project_url||'/functions/v1/process-scheduled-messages',
  headers:=jsonb_build_object('Content-Type','application/json','apikey',service_key,'Authorization','Bearer '||service_key),
  body:='{}'::jsonb,timeout_milliseconds:=10000
 );
end;
$$;
revoke all on function private.invoke_scheduled_message_worker() from public,anon,authenticated;
grant usage on schema private to postgres;
select vault.create_secret('https://eityouqodufhqccwtgxc.supabase.co','nexacrm_project_url','NexaCRM scheduled messaging Edge Function URL')
where not exists(select 1 from vault.secrets where name='nexacrm_project_url');
select cron.unschedule(jobid) from cron.job where jobname='nexacrm-scheduled-message-worker';
select cron.schedule('nexacrm-scheduled-message-worker','*/5 * * * *','select private.invoke_scheduled_message_worker();');
