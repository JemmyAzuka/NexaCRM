-- Cover foreign keys used by joins and referential actions.
create index if not exists activity_log_workspace_actor_fk_idx on public.activity_log (workspace_id, actor_id);
create index if not exists activity_log_actor_fk_idx on public.activity_log (actor_id);
create index if not exists communication_logs_customer_fk_idx on public.communication_logs (customer_id);
create index if not exists communication_logs_sent_by_fk_idx on public.communication_logs (sent_by);
create index if not exists customers_owner_fk_idx on public.customers (owner_id);
create index if not exists customers_workspace_owner_fk_idx on public.customers (workspace_id, owner_id);
create index if not exists follow_up_rules_assigned_to_fk_idx on public.follow_up_rules (assigned_to);
create index if not exists follow_up_rules_created_by_fk_idx on public.follow_up_rules (created_by);
create index if not exists invoices_customer_fk_idx on public.invoices (customer_id);
create index if not exists invoices_workspace_customer_fk_idx on public.invoices (workspace_id, customer_id);
create index if not exists leads_customer_fk_idx on public.leads (customer_id);
create index if not exists leads_workspace_customer_fk_idx on public.leads (workspace_id, customer_id);
create index if not exists leads_owner_fk_idx on public.leads (owner_id);
create index if not exists leads_workspace_owner_fk_idx on public.leads (workspace_id, owner_id);
create index if not exists payments_invoice_fk_idx on public.payments (invoice_id);
create index if not exists scheduled_messages_created_by_fk_idx on public.scheduled_messages (created_by);
create index if not exists scheduled_messages_customer_fk_idx on public.scheduled_messages (customer_id);
create index if not exists scheduled_task_rules_assigned_to_fk_idx on public.scheduled_task_rules (assigned_to);
create index if not exists scheduled_task_rules_created_by_fk_idx on public.scheduled_task_rules (created_by);
create index if not exists tasks_assigned_to_fk_idx on public.tasks (assigned_to);
create index if not exists tasks_workspace_assigned_to_fk_idx on public.tasks (workspace_id, assigned_to);
create index if not exists tasks_automation_rule_fk_idx on public.tasks (automation_rule_id);
create index if not exists tasks_customer_fk_idx on public.tasks (customer_id);
create index if not exists tasks_workspace_customer_fk_idx on public.tasks (workspace_id, customer_id);
create index if not exists tasks_workspace_lead_fk_idx on public.tasks (workspace_id, lead_id);
create index if not exists tasks_scheduled_rule_fk_idx on public.tasks (scheduled_rule_id);
create index if not exists workspace_invitations_invited_by_fk_idx on public.workspace_invitations (invited_by);
create index if not exists workspace_invitations_invited_user_fk_idx on public.workspace_invitations (invited_user_id);
create index if not exists workspace_whatsapp_numbers_created_by_fk_idx on public.workspace_whatsapp_numbers (created_by);

-- Keep workspace reads separate from finance write permissions so SELECT
-- does not evaluate two permissive policies for the same authenticated user.
drop policy if exists invoices_manage_finance on public.invoices;
create policy invoices_insert_finance on public.invoices
  for insert to authenticated
  with check (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  );
create policy invoices_update_finance on public.invoices
  for update to authenticated
  using (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  )
  with check (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  );
create policy invoices_delete_finance on public.invoices
  for delete to authenticated
  using (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  );

drop policy if exists payments_manage_finance on public.payments;
create policy payments_insert_finance on public.payments
  for insert to authenticated
  with check (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  );
create policy payments_update_finance on public.payments
  for update to authenticated
  using (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  )
  with check (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  );
create policy payments_delete_finance on public.payments
  for delete to authenticated
  using (
    workspace_id = (select private.current_workspace_id())
    and (select private.can_manage_finance())
  );
