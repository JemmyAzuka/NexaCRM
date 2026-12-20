drop policy if exists billing_events_service_role_all on private.billing_events;
create policy billing_events_service_role_all on private.billing_events for all to service_role using(true) with check(true);
drop policy if exists billing_webhook_events_service_role_all on public.billing_webhook_events;
create policy billing_webhook_events_service_role_all on public.billing_webhook_events for all to service_role using(true) with check(true);
