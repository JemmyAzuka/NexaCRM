create table if not exists public.platform_admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.platform_admin_audit_log enable row level security;
revoke all on public.platform_admin_audit_log from public, anon, authenticated;
grant all on public.platform_admin_audit_log to service_role;
create index if not exists platform_admin_audit_log_created_at_idx on public.platform_admin_audit_log(created_at desc);
create index if not exists platform_admin_audit_log_actor_idx on public.platform_admin_audit_log(actor_user_id, created_at desc);
drop table if exists private.platform_admin_audit_log;
