create policy platform_admin_audit_service_role
on public.platform_admin_audit_log
for all
to service_role
using (true)
with check (true);