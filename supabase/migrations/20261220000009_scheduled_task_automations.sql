create extension if not exists pg_cron;

create table if not exists public.scheduled_task_rules (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 rule_type text not null check (rule_type in ('invoice_due','invoice_overdue','lead_inactive')),
 threshold_days integer not null default 3 check (threshold_days between 0 and 365),
 task_title text not null check (length(trim(task_title)) between 1 and 180),
 assigned_to uuid references public.profiles(id) on delete set null,
 is_active boolean not null default true,
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists scheduled_task_rules_workspace_type_idx on public.scheduled_task_rules(workspace_id,rule_type) where is_active;
alter table public.tasks add column if not exists invoice_id uuid references public.invoices(id) on delete cascade;
alter table public.tasks add column if not exists scheduled_rule_id uuid references public.scheduled_task_rules(id) on delete set null;
create unique index if not exists tasks_invoice_scheduled_rule_uidx on public.tasks(invoice_id,scheduled_rule_id) where invoice_id is not null and scheduled_rule_id is not null;
create unique index if not exists tasks_lead_scheduled_rule_uidx on public.tasks(lead_id,scheduled_rule_id) where lead_id is not null and scheduled_rule_id is not null;

alter table public.scheduled_task_rules enable row level security;
drop policy if exists scheduled_task_rules_read_workspace on public.scheduled_task_rules;
create policy scheduled_task_rules_read_workspace on public.scheduled_task_rules for select to authenticated using (workspace_id=(select private.current_workspace_id()));
drop policy if exists scheduled_task_rules_insert_manager on public.scheduled_task_rules;
create policy scheduled_task_rules_insert_manager on public.scheduled_task_rules for insert to authenticated with check (
 workspace_id=(select private.current_workspace_id())
 and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
 and (created_by is null or created_by=(select auth.uid()))
 and (assigned_to is null or exists(select 1 from public.profiles p where p.id=scheduled_task_rules.assigned_to and p.workspace_id=scheduled_task_rules.workspace_id))
);
drop policy if exists scheduled_task_rules_update_manager on public.scheduled_task_rules;
create policy scheduled_task_rules_update_manager on public.scheduled_task_rules for update to authenticated using (
 workspace_id=(select private.current_workspace_id()) and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
) with check (
 workspace_id=(select private.current_workspace_id())
 and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
 and (created_by is null or created_by=(select auth.uid()))
 and (assigned_to is null or exists(select 1 from public.profiles p where p.id=scheduled_task_rules.assigned_to and p.workspace_id=scheduled_task_rules.workspace_id))
);
drop policy if exists scheduled_task_rules_delete_manager on public.scheduled_task_rules;
create policy scheduled_task_rules_delete_manager on public.scheduled_task_rules for delete to authenticated using (
 workspace_id=(select private.current_workspace_id()) and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
);
grant select,insert,update,delete on public.scheduled_task_rules to authenticated;

create or replace function private.run_scheduled_task_automations()
returns integer language plpgsql security definer set search_path='' as $$
declare rule record; inserted_count integer:=0; affected integer:=0;
begin
 for rule in select id,workspace_id,rule_type,threshold_days,task_title,assigned_to from public.scheduled_task_rules where is_active loop
  if rule.rule_type='invoice_due' then
   insert into public.tasks(workspace_id,assigned_to,customer_id,invoice_id,scheduled_rule_id,title,description,due_at,status)
   select i.workspace_id,coalesce(rule.assigned_to,c.owner_id),i.customer_id,i.id,rule.id,rule.task_title,
    'Invoice '||i.invoice_number||' is due on '||i.due_date::text,now(),'open'::public.task_status
   from public.invoices i join public.customers c on c.id=i.customer_id and c.workspace_id=i.workspace_id
   left join lateral (select coalesce(sum(p.amount),0) paid from public.payments p where p.invoice_id=i.id and p.workspace_id=i.workspace_id and p.status='paid') pay on true
   where i.workspace_id=rule.workspace_id and i.status not in ('paid','void') and i.due_date=current_date+rule.threshold_days and i.amount>pay.paid
   on conflict (invoice_id,scheduled_rule_id) where invoice_id is not null and scheduled_rule_id is not null do nothing;
  elsif rule.rule_type='invoice_overdue' then
   insert into public.tasks(workspace_id,assigned_to,customer_id,invoice_id,scheduled_rule_id,title,description,due_at,status)
   select i.workspace_id,coalesce(rule.assigned_to,c.owner_id),i.customer_id,i.id,rule.id,rule.task_title,
    'Invoice '||i.invoice_number||' was due on '||i.due_date::text,now(),'open'::public.task_status
   from public.invoices i join public.customers c on c.id=i.customer_id and c.workspace_id=i.workspace_id
   left join lateral (select coalesce(sum(p.amount),0) paid from public.payments p where p.invoice_id=i.id and p.workspace_id=i.workspace_id and p.status='paid') pay on true
   where i.workspace_id=rule.workspace_id and i.status not in ('paid','void') and i.due_date<current_date and i.amount>pay.paid
   on conflict (invoice_id,scheduled_rule_id) where invoice_id is not null and scheduled_rule_id is not null do nothing;
  elsif rule.rule_type='lead_inactive' then
   insert into public.tasks(workspace_id,assigned_to,customer_id,lead_id,scheduled_rule_id,title,description,due_at,status)
   select l.workspace_id,coalesce(rule.assigned_to,l.owner_id),l.customer_id,l.id,rule.id,rule.task_title,
    'Lead '||l.contact_name||' has not been updated for at least '||rule.threshold_days||' days.',now(),'open'::public.task_status
   from public.leads l where l.workspace_id=rule.workspace_id and l.stage not in ('won','lost')
    and l.updated_at<=now()-make_interval(days=>rule.threshold_days)
   on conflict (lead_id,scheduled_rule_id) where lead_id is not null and scheduled_rule_id is not null do nothing;
  end if;
  get diagnostics affected=row_count; inserted_count:=inserted_count+affected;
 end loop;
 return inserted_count;
end;
$$;
revoke all on function private.run_scheduled_task_automations() from public,anon,authenticated;
grant usage on schema private to postgres;
select cron.unschedule(jobid) from cron.job where jobname='nexacrm-scheduled-task-automations';
select cron.schedule('nexacrm-scheduled-task-automations','0 8 * * *','select private.run_scheduled_task_automations();');
