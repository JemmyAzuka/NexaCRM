-- Add Flutterwave as a tenant-owned provider and secure verified payment recording.
alter table private.workspace_integrations drop constraint if exists workspace_integrations_provider_check;
alter table private.workspace_integrations add constraint workspace_integrations_provider_check
  check (provider in ('email_resend','whatsapp_cloud','paystack','flutterwave'));

create or replace function public.set_workspace_integration_secret(p_workspace_id uuid,p_provider text,p_secret text,p_config jsonb,p_connected_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_secret_id uuid; v_name text;
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 if p_provider not in ('email_resend','whatsapp_cloud','paystack','flutterwave') then raise exception 'Unsupported integration provider'; end if;
 if p_secret is null or length(trim(p_secret)) < 8 then raise exception 'Provider credential is invalid'; end if;
 if not exists (select 1 from public.workspaces w where w.id=p_workspace_id) then raise exception 'Workspace not found'; end if;
 v_name := 'nexacrm_' || p_workspace_id::text || '_' || p_provider;
 select wi.secret_id into v_secret_id from private.workspace_integrations wi where wi.workspace_id=p_workspace_id and wi.provider=p_provider for update;
 if v_secret_id is null then
  v_secret_id := vault.create_secret(p_secret,v_name,'NexaCRM tenant integration credential',null);
  insert into private.workspace_integrations(workspace_id,provider,secret_id,config,connected_by)
  values(p_workspace_id,p_provider,v_secret_id,coalesce(p_config,'{}'::jsonb),p_connected_by)
  on conflict(workspace_id,provider) do update set secret_id=excluded.secret_id,config=excluded.config,connected_by=excluded.connected_by,updated_at=now();
 else
  perform vault.update_secret(v_secret_id,p_secret,v_name,'NexaCRM tenant integration credential',null);
  update private.workspace_integrations set config=coalesce(p_config,'{}'::jsonb),connected_by=p_connected_by,updated_at=now()
  where workspace_id=p_workspace_id and provider=p_provider;
 end if;
end; $$;

drop function if exists public.record_verified_invoice_payment(uuid,numeric,text,text);
create or replace function public.record_verified_invoice_payment(
 p_actor_id uuid, p_workspace_id uuid, target_invoice_id uuid,
 payment_amount numeric, payment_reference text, payment_provider text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor_role public.member_role; actor_workspace uuid; invoice_row public.invoices%rowtype;
 already_paid numeric(14,2); existing_payment public.payments%rowtype; new_payment_id uuid;
 provider_label text := lower(trim(payment_provider));
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'Service role required'; end if;
 select p.role,p.workspace_id into actor_role,actor_workspace from public.profiles p
  where p.id=p_actor_id and p.is_active=true;
 if actor_workspace is null or actor_workspace<>p_workspace_id or actor_role not in ('super_admin','admin','accountant') then
  raise exception 'Actor is not an active finance user in this workspace';
 end if;
 if payment_amount is null or payment_amount<=0 or nullif(trim(payment_reference),'') is null then
  raise exception 'A valid verified amount and reference are required';
 end if;
 if provider_label not in ('flutterwave','paystack') then raise exception 'Unsupported verified payment provider'; end if;
 if length(payment_reference)>128 then raise exception 'Payment reference is too long'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text||':'||provider_label||':'||payment_reference,0));
 select * into existing_payment from public.payments where workspace_id=p_workspace_id and provider=provider_label and provider_reference=trim(payment_reference) limit 1;
 if found then
  if existing_payment.invoice_id<>target_invoice_id or existing_payment.amount<>payment_amount then raise exception 'This provider reference has already been used'; end if;
  return existing_payment.id;
 end if;
 select * into invoice_row from public.invoices where id=target_invoice_id and workspace_id=p_workspace_id for update;
 if not found then raise exception 'Invoice not found in this workspace'; end if;
 if invoice_row.status='void' then raise exception 'This invoice cannot accept payment'; end if;
 select coalesce(sum(p.amount),0) into already_paid from public.payments p
  where p.invoice_id=target_invoice_id and p.workspace_id=p_workspace_id and p.status='paid';
 if already_paid+payment_amount>invoice_row.amount then raise exception 'Verified payment exceeds the outstanding invoice balance'; end if;
 insert into public.payments(workspace_id,invoice_id,amount,provider,provider_reference,status,paid_at)
  values(p_workspace_id,target_invoice_id,payment_amount,provider_label,trim(payment_reference),'paid',now()) returning id into new_payment_id;
 update public.invoices set status=case when already_paid+payment_amount>=invoice_row.amount then 'paid' when status='draft' then 'sent' else status end
  where id=target_invoice_id and workspace_id=p_workspace_id;
 return new_payment_id;
end; $$;
revoke all on function public.record_verified_invoice_payment(uuid,uuid,uuid,numeric,text,text) from public,anon,authenticated;
grant execute on function public.record_verified_invoice_payment(uuid,uuid,uuid,numeric,text,text) to service_role;
