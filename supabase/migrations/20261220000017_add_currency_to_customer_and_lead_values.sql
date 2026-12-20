alter table public.customers add column if not exists currency text not null default 'NGN';
alter table public.leads add column if not exists currency text not null default 'NGN';
alter table public.customers add constraint customers_currency_code_check check (currency ~ '^[A-Z]{3}$');
alter table public.leads add constraint leads_currency_code_check check (currency ~ '^[A-Z]{3}$');
