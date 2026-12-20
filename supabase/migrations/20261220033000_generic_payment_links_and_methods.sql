alter table public.invoices
  add column if not exists payment_url text;

alter table public.invoices
  drop constraint if exists invoices_payment_url_http_check;
alter table public.invoices
  add constraint invoices_payment_url_http_check
  check (
    payment_url is null
    or (
      length(payment_url) <= 2048
      and payment_url ~* '^https?://'
    )
  );

drop function if exists public.record_invoice_payment(uuid, numeric, text);
create or replace function public.record_invoice_payment(
  target_invoice_id uuid,
  payment_amount numeric,
  payment_reference text default null,
  payment_provider text default 'manual'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  caller_role public.member_role;
  caller_workspace uuid;
  invoice_row public.invoices%rowtype;
  already_paid numeric(14,2);
  new_payment_id uuid;
  provider_label text := coalesce(nullif(trim(payment_provider), ''), 'manual');
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  caller_workspace := private.current_workspace_id();
  caller_role := private.current_member_role();
  if caller_workspace is null or caller_role not in ('super_admin','admin','accountant') then
    raise exception 'Only workspace finance users can record payments';
  end if;
  if payment_amount is null or payment_amount <= 0 then
    raise exception 'Payment amount must be greater than zero';
  end if;
  if length(provider_label) > 64 or provider_label ~ '[[:cntrl:]]' then
    raise exception 'Payment provider or method must be 64 characters or fewer';
  end if;

  select * into invoice_row from public.invoices
    where id = target_invoice_id and workspace_id = caller_workspace
    for update;
  if not found then raise exception 'Invoice not found in this workspace'; end if;
  if invoice_row.status = 'void' then raise exception 'Cannot record a payment against a void invoice'; end if;

  select coalesce(sum(p.amount), 0) into already_paid
    from public.payments p
    where p.invoice_id = target_invoice_id
      and p.workspace_id = caller_workspace
      and p.status = 'paid';
  if already_paid + payment_amount > invoice_row.amount then
    raise exception 'Payment exceeds the outstanding invoice balance';
  end if;

  insert into public.payments (
    workspace_id, invoice_id, amount, provider, provider_reference, status, paid_at
  ) values (
    caller_workspace, target_invoice_id, payment_amount, provider_label,
    nullif(trim(payment_reference), ''), 'paid', now()
  ) returning id into new_payment_id;

  update public.invoices set status = case
    when already_paid + payment_amount >= invoice_row.amount then 'paid'
    when status = 'draft' then 'sent'
    else status
  end
  where id = target_invoice_id and workspace_id = caller_workspace;

  return new_payment_id;
end;
$function$;

revoke all on function public.record_invoice_payment(uuid, numeric, text, text) from public, anon;
grant execute on function public.record_invoice_payment(uuid, numeric, text, text) to authenticated;
