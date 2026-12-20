create or replace function private.invoke_scheduled_message_worker()
returns void language plpgsql security definer set search_path='' as $$
declare project_url text; publishable_key text; cron_secret text;
begin
 select decrypted_secret into project_url from vault.decrypted_secrets where name='nexacrm_project_url' limit 1;
 select decrypted_secret into publishable_key from vault.decrypted_secrets where name='nexacrm_publishable_key' limit 1;
 select decrypted_secret into cron_secret from vault.decrypted_secrets where name='nexacrm_cron_secret' limit 1;
 if project_url is null or publishable_key is null or cron_secret is null then return; end if;
 perform net.http_post(
  url:=project_url||'/functions/v1/process-scheduled-messages',
  headers:=jsonb_build_object('Content-Type','application/json','apikey',publishable_key,'Authorization','Bearer '||cron_secret),
  body:='{}'::jsonb,timeout_milliseconds:=10000
 );
end;
$$;
revoke all on function private.invoke_scheduled_message_worker() from public,anon,authenticated;
select vault.create_secret('sb_publishable_It1vIXP4CpIcuAtbzpi6DQ_83hBscDP','nexacrm_publishable_key','NexaCRM public API key used by scheduled worker gateway')
where not exists(select 1 from vault.secrets where name='nexacrm_publishable_key');