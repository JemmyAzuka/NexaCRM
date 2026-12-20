create policy "workspace_admins_update_own"
on public.workspaces
for update
to authenticated
using (
  id = (select private.current_workspace_id())
  and (select private.current_member_role()) in ('admin', 'super_admin')
)
with check (
  id = (select private.current_workspace_id())
  and (select private.current_member_role()) in ('admin', 'super_admin')
);
