alter table public.billing_webhook_events add column if not exists locked_at timestamptz;
create or replace function public.claim_billing_webhook_event(p_event_id text,p_event_type text)
returns boolean language plpgsql security definer set search_path='' as $$
declare claimed boolean;
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 insert into public.billing_webhook_events(event_id,event_type) values(p_event_id,p_event_type) on conflict(event_id) do nothing;
 update public.billing_webhook_events set locked_at=now(),last_error=null
 where event_id=p_event_id and processed_at is null and (locked_at is null or locked_at<now()-interval '5 minutes');
 get diagnostics claimed=row_count;
 return claimed;
end; $$;
create or replace function public.complete_billing_webhook_event(p_event_id text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 update public.billing_webhook_events set processed_at=now(),locked_at=null,last_error=null where event_id=p_event_id;
end; $$;
create or replace function public.fail_billing_webhook_event(p_event_id text,p_error text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 update public.billing_webhook_events set locked_at=null,last_error=left(coalesce(p_error,'Unknown error'),1000) where event_id=p_event_id and processed_at is null;
end; $$;
revoke all on function public.claim_billing_webhook_event(text,text) from public,anon,authenticated;
revoke all on function public.complete_billing_webhook_event(text) from public,anon,authenticated;
revoke all on function public.fail_billing_webhook_event(text,text) from public,anon,authenticated;
grant execute on function public.claim_billing_webhook_event(text,text) to service_role;
grant execute on function public.complete_billing_webhook_event(text) to service_role;
grant execute on function public.fail_billing_webhook_event(text,text) to service_role;
