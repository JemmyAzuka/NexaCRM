drop policy if exists follow_up_rules_update_manager on public.follow_up_rules;
create policy follow_up_rules_update_manager on public.follow_up_rules for update to authenticated
using (workspace_id=(select private.current_workspace_id()) and (select private.current_member_role()) in ('admin','super_admin','sales_manager'))
with check (
 workspace_id=(select private.current_workspace_id())
 and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
 and (assigned_to is null or exists(select 1 from public.profiles p where p.id=follow_up_rules.assigned_to and p.workspace_id=follow_up_rules.workspace_id))
);
drop policy if exists scheduled_task_rules_update_manager on public.scheduled_task_rules;
create policy scheduled_task_rules_update_manager on public.scheduled_task_rules for update to authenticated
using (workspace_id=(select private.current_workspace_id()) and (select private.current_member_role()) in ('admin','super_admin','sales_manager'))
with check (
 workspace_id=(select private.current_workspace_id())
 and (select private.current_member_role()) in ('admin','super_admin','sales_manager')
 and (assigned_to is null or exists(select 1 from public.profiles p where p.id=scheduled_task_rules.assigned_to and p.workspace_id=scheduled_task_rules.workspace_id))
);