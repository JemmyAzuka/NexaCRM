drop extension if exists pg_net;
create extension pg_net with schema extensions;

create or replace function public.claim_scheduled_messages(batch_limit integer default 25)
returns setof public.scheduled_messages
language plpgsql
security definer
set search_path=''
as $$
begin
 update public.scheduled_messages
 set status='failed',
     error_message='The scheduled worker stopped before confirming delivery. Check the email or WhatsApp provider before scheduling another send.',
     updated_at=now()
 where status='processing' and updated_at<now()-interval '15 minutes';

 return query
 with candidates as (
  select sm.id from public.scheduled_messages sm
  where sm.status='pending' and sm.scheduled_at<=now()
  order by sm.scheduled_at
  for update skip locked
  limit least(greatest(coalesce(batch_limit,25),1),100)
 )
 update public.scheduled_messages sm
 set status='processing',updated_at=now()
 from candidates c
 where sm.id=c.id
 returning sm.*;
end;
$$;
revoke all on function public.claim_scheduled_messages(integer) from public,anon,authenticated;
grant execute on function public.claim_scheduled_messages(integer) to service_role;
