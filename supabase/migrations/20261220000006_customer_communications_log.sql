create table if not exists public.communication_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  sent_by uuid references public.profiles(id) on delete set null,
  channel text not null check (channel in ('email','whatsapp')),
  recipient text not null,
  subject text,
  body text not null,
  status text not null check (status in ('sent','failed')),
  provider_reference text,
  error_message text,
  created_at timestamptz not null default now()
);
create index if not exists communication_logs_workspace_created_idx
  on public.communication_logs (workspace_id, created_at desc);
alter table public.communication_logs enable row level security;
drop policy if exists communication_logs_read_workspace on public.communication_logs;
create policy communication_logs_read_workspace on public.communication_logs
  for select to authenticated
  using (workspace_id = (select private.current_workspace_id()));
revoke all on public.communication_logs from anon, authenticated;
grant select on public.communication_logs to authenticated;
