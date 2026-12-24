-- Generate the scheduled-message worker token in Vault without exposing it to the
-- application bundle, GitHub, or the operator's chat session.
do $secret$
begin
  if not exists (select 1 from vault.secrets where name = 'nexacrm_cron_secret') then
    perform vault.create_secret(
      encode(gen_random_bytes(32), 'hex'),
      'nexacrm_cron_secret',
      'NexaCRM scheduled message worker authorization token'
    );
  end if;
end;
$secret$;

-- Only a service-role Edge Function may retrieve the token for comparison.
create or replace function public.get_nexacrm_cron_secret()
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  secret_value text;
begin
  if current_setting('request.jwt.claim.role', true) <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  select decrypted_secret into secret_value
  from vault.decrypted_secrets
  where name = 'nexacrm_cron_secret'
  limit 1;
  if secret_value is null then
    raise exception 'Scheduled worker secret is not configured' using errcode = 'P0001';
  end if;
  return secret_value;
end;
$function$;

revoke all on function public.get_nexacrm_cron_secret() from public, anon, authenticated;
grant execute on function public.get_nexacrm_cron_secret() to service_role;
