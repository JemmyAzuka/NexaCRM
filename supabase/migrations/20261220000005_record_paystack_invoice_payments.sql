create unique index if not exists payments_provider_reference_unique
  on public.payments (provider, provider_reference)
  where provider_reference is not null;

create or replace function public.record_paystack_invoice_payment(
  target_invoice_id uuid,
  payment_amount numeric,
  payment_reference text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  caller_role public.member_role;
  caller_workspace uuid;
  invoice_row public.invoices%rowtype;
  already_paid numeric(14,2);
  existing_payment public.payments%rowtype;
  new_payment_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  caller_workspace := private.current_workspace_id();
  caller_role := private.current_member_role();
  if caller_workspace is null or caller_role not in ('super_admin','admin','accountant') then
    raise exception 'Only workspace finance users can record online payments';
  end if;
  if payment_amount is null or payment_amount <= 0 or nullif(trim(payment_reference), '') is null then
    raise exception 'A valid payment amount and reference are required';
  end if;

  select * into existing_payment from public.payments
    where provider = 'paystack' and provider_reference = trim(payment_reference) limit 1;
  if found then
    if existing_payment.invoice_id <> target_invoice_id or existing_payment.workspace_id <> caller_workspace then
      raise exception 'This Paystack reference has already been used';
    end if;
    return existing_payment.id;
  end if;

  select * into invoice_row from public.invoices
    where id = target_invoice_id and workspace_id = caller_workspace
    for update;
  if not found then raise exception 'Invoice not found in this workspace'; end if;
  if invoice_row.status = 'void' or invoice_row.currency <> 'NGN' then
    raise exception 'This invoice cannot accept a Paystack payment';
  end if;

  select coalesce(sum(p.amount), 0) into already_paid
    from public.payments p
    where p.invoice_id = target_invoice_id and p.workspace_id = caller_workspace and p.status = 'paid';
  if already_paid + payment_amount > invoice_row.amount then
    raise exception 'Verified payment exceeds the outstanding invoice balance';
  end if;

  insert into public.payments (workspace_id, invoice_id, amount, provider, provider_reference, status, paid_at)
    values (caller_workspace, target_invoice_id, payment_amount, 'paystack', trim(payment_reference), 'paid', now())
    returning id into new_payment_id;

  update public.invoices set status = case
    when already_paid + payment_amount >= invoice_row.amount then 'paid'
    when status = 'draft' then 'sent'
    else status
  end
  where id = target_invoice_id and workspace_id = caller_workspace;

  return new_payment_id;
end;
$$;

revoke all on function public.record_paystack_invoice_payment(uuid, numeric, text) from public, anon;
grant execute on function public.record_paystack_invoice_payment(uuid, numeric, text) to authenticated;
