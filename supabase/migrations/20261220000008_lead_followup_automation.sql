create table if not exists public.follow_up_rules (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 trigger_stage text not null check (trigger_stage in ('new','qualified','proposal','negotiation','won','lost')),
 delay_days integer not null default 1 check (delay_days between 0 and 365),
 task_title text not null check (length(trim(task_title)) between 1 and 180),
 assigned_to uuid references public.profiles(id) on delete set null,
 is_active boolean not null default true,
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists follow_up_rules_workspace_stage_idx on public.follow_up_rules(workspace_id,trigger_stage) where is_active;
alter table public.follow_up_rules enable row level security;
drop policy if exists follow_up_rules_read_workspace on public.follow_up_rules;
create policy follow_up_rules_read_workspace on public.follow_up_rules for select to authenticated using (workspace_id=(select private.current_workspace_id()));
drop policy if exists follow_up_rules_insert_manager on public.follow_up_rules;
create policy follow_up_rules_insert_manager on public.follow_up_rules for insert to authenticated
with check (
 workspace_id=(select private.current_workspace_id())
 and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
 and (created_by is null or created_by=(select auth.uid()))
 and (assigned_to is null or exists(select 1 from public.profiles p where p.id=follow_up_rules.assigned_to and p.workspace_id=follow_up_rules.workspace_id))
);
drop policy if exists follow_up_rules_update_manager on public.follow_up_rules;
create policy follow_up_rules_update_manager on public.follow_up_rules for update to authenticated
using (workspace_id=(select private.current_workspace_id()) and (select private.current_member_role()) in ('admin','super_admin','sales_manager'))
with check (
 workspace_id=(select private.current_workspace_id())
 and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
 and (created_by is null or created_by=(select auth.uid()))
 and (assigned_to is null or exists(select 1 from public.profiles p where p.id=follow_up_rules.assigned_to and p.workspace_id=follow_up_rules.workspace_id))
);
grant select,insert,update,delete on public.follow_up_rules to authenticated;
alter table public.tasks add column if not exists automation_rule_id uuid references public.follow_up_rules(id) on delete set null;
create unique index if not exists tasks_lead_automation_rule_uidx on public.tasks(lead_id,automation_rule_id) where lead_id is not null and automation_rule_id is not null;
create or replace function public.create_lead_followup_tasks() returns trigger language plpgsql security invoker set search_path=public as $$
declare rule record;
begin
 if tg_op='UPDATE' and old.stage is not distinct from new.stage then return new; end if;
 for rule in select id,delay_days,task_title,assigned_to from public.follow_up_rules where workspace_id=new.workspace_id and trigger_stage=new.stage::text and is_active loop
  insert into public.tasks(workspace_id,assigned_to,lead_id,automation_rule_id,title,due_at,status)
  values(new.workspace_id,coalesce(rule.assigned_to,new.owner_id),new.id,rule.id,rule.task_title,now()+make_interval(days=>rule.delay_days),'open'::public.task_status)
  on conflict (lead_id,automation_rule_id) where lead_id is not null and automation_rule_id is not null do nothing;
 end loop;
 return new;
end;
$$;
revoke all on function public.create_lead_followup_tasks() from public,anon,authenticated;
drop trigger if exists leads_create_followup_tasks on public.leads;
create trigger leads_create_followup_tasks after insert or update of stage on public.leads for each row execute function public.create_lead_followup_tasks();
