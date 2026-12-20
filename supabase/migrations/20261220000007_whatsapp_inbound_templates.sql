alter table public.communication_logs alter column customer_id drop not null;
alter table public.communication_logs add column if not exists direction text not null default 'outbound';
alter table public.communication_logs drop constraint if exists communication_logs_status_check;
alter table public.communication_logs add constraint communication_logs_status_check check (status in ('sent','failed','received','delivered','read'));
alter table public.communication_logs add constraint communication_logs_direction_check check (direction in ('inbound','outbound'));
create unique index if not exists communication_logs_provider_reference_uidx on public.communication_logs(channel,provider_reference) where provider_reference is not null;
alter table public.customers add column if not exists whatsapp_opt_in boolean not null default false;
alter table public.customers add column if not exists phone_normalized text generated always as (regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g')) stored;
create index if not exists customers_workspace_phone_normalized_idx on public.customers(workspace_id,phone_normalized);
create table if not exists public.workspace_whatsapp_numbers (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
 phone_number_id text not null unique,
 display_phone_number text,
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now()
);
alter table public.workspace_whatsapp_numbers enable row level security;
drop policy if exists workspace_whatsapp_numbers_admin_read on public.workspace_whatsapp_numbers;
create policy workspace_whatsapp_numbers_admin_read on public.workspace_whatsapp_numbers
 for select to authenticated
 using (workspace_id = (select private.current_workspace_id()) and (select private.current_member_role()) in ('admin','super_admin'));
revoke all on public.workspace_whatsapp_numbers from anon, authenticated;
grant select on public.workspace_whatsapp_numbers to authenticated;
