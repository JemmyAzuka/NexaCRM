create table if not exists public.billing_webhook_events(
 event_id text primary key,
 event_type text not null,
 processed_at timestamptz,
 last_error text,
 created_at timestamptz not null default now()
);
alter table public.billing_webhook_events enable row level security;
revoke all on public.billing_webhook_events from public,anon,authenticated;
grant all on public.billing_webhook_events to service_role;
