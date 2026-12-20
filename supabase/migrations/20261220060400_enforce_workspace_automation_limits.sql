create or replace function private.enforce_workspace_automation_limit()
returns trigger language plpgsql security definer set search_path='' as $$
declare plan_cap integer; used_count bigint; subscription_status text;
begin
 select p.max_automations,s.status into plan_cap,subscription_status
 from public.workspace_subscriptions s join public.billing_plans p on p.id=s.plan_id
 where s.workspace_id=new.workspace_id;
 if plan_cap is null or subscription_status not in ('active','trialing') then raise exception 'Workspace subscription is not active'; end if;
 select
  (select count(*) from public.follow_up_rules r where r.workspace_id=new.workspace_id and r.is_active=true)
  +(select count(*) from public.scheduled_task_rules r where r.workspace_id=new.workspace_id and r.is_active=true)
 into used_count;
 if coalesce(new.is_active,true) and used_count>=plan_cap then
  raise exception 'Your workspace plan allows up to % active automations. Upgrade to add more.',plan_cap using errcode='23514';
 end if;
 return new;
end; $$;
revoke all on function private.enforce_workspace_automation_limit() from public,anon,authenticated;
drop trigger if exists enforce_follow_up_automation_limit on public.follow_up_rules;
create trigger enforce_follow_up_automation_limit before insert or update of is_active on public.follow_up_rules for each row execute function private.enforce_workspace_automation_limit();
drop trigger if exists enforce_scheduled_task_automation_limit on public.scheduled_task_rules;
create trigger enforce_scheduled_task_automation_limit before insert or update of is_active on public.scheduled_task_rules for each row execute function private.enforce_workspace_automation_limit();
