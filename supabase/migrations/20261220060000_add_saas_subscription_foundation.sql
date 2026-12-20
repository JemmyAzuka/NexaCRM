create table if not exists public.billing_plans (
 id uuid primary key default gen_random_uuid(),
 code text not null unique,
 name text not null,
 description text not null default '',
 currency text not null default 'USD' check(currency ~ '^[A-Z]{3}$'),
 monthly_amount_minor bigint,
 yearly_amount_minor bigint,
 stripe_monthly_price_id text,
 stripe_yearly_price_id text,
 max_staff integer not null check(max_staff>0),
 max_customers integer not null check(max_customers>0),
 max_leads integer not null check(max_leads>0),
 monthly_message_limit integer not null check(monthly_message_limit>=0),
 max_automations integer not null check(max_automations>=0),
 is_free boolean not null default false,
 is_public boolean not null default true,
 is_active boolean not null default true,
 sort_order integer not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint billing_plan_prices_nonnegative check((monthly_amount_minor is null or monthly_amount_minor>=0) and (yearly_amount_minor is null or yearly_amount_minor>=0))
);
create table if not exists public.workspace_subscriptions (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
 plan_id uuid not null references public.billing_plans(id),
 status text not null default 'active' check(status in ('trialing','active','past_due','canceled','unpaid','incomplete','incomplete_expired','paused')),
 billing_interval text check(billing_interval in ('month','year')),
 stripe_customer_id text unique,
 stripe_subscription_id text unique,
 current_period_start timestamptz,
 current_period_end timestamptz,
 trial_end timestamptz,
 cancel_at_period_end boolean not null default false,
 canceled_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists workspace_subscriptions_plan_id_idx on public.workspace_subscriptions(plan_id);
create index if not exists workspace_subscriptions_status_idx on public.workspace_subscriptions(status);
alter table public.billing_plans enable row level security;
alter table public.workspace_subscriptions enable row level security;
revoke all on public.billing_plans,public.workspace_subscriptions from anon,authenticated;
grant select on public.billing_plans to authenticated,service_role;
grant select on public.workspace_subscriptions to authenticated;
grant all on public.workspace_subscriptions to service_role;
drop policy if exists "Public plans visible to signed in users" on public.billing_plans;
create policy "Public plans visible to signed in users" on public.billing_plans for select to authenticated using(is_public=true and is_active=true);
drop policy if exists "Workspace members can view subscription" on public.workspace_subscriptions;
create policy "Workspace members can view subscription" on public.workspace_subscriptions for select to authenticated using(workspace_id=(select private.current_workspace_id()));
insert into public.billing_plans(code,name,description,currency,max_staff,max_customers,max_leads,monthly_message_limit,max_automations,is_free,sort_order)
values
 ('free','Free','Get started with core customer and sales tracking.','USD',2,100,50,100,1,true,0),
 ('starter','Starter','For small teams ready to automate follow-up.','USD',5,1000,500,1000,5,false,1),
 ('growth','Growth','For growing businesses with larger teams.','USD',20,10000,5000,10000,25,false,2),
 ('scale','Scale','For larger teams and higher-volume operations.','USD',100,100000,50000,100000,100,false,3)
on conflict(code) do update set name=excluded.name,description=excluded.description,max_staff=excluded.max_staff,max_customers=excluded.max_customers,max_leads=excluded.max_leads,monthly_message_limit=excluded.monthly_message_limit,max_automations=excluded.max_automations,is_free=excluded.is_free,sort_order=excluded.sort_order,updated_at=now();
create or replace function private.assign_free_workspace_subscription()
returns trigger language plpgsql security definer set search_path='' as $$
declare free_plan_id uuid;
begin
 select id into free_plan_id from public.billing_plans where code='free' and is_active=true and is_free=true;
 if free_plan_id is null then raise exception 'Default free plan is not configured'; end if;
 insert into public.workspace_subscriptions(workspace_id,plan_id,status)
 values(new.id,free_plan_id,'active')
 on conflict(workspace_id) do nothing;
 return new;
end; $$;
revoke all on function private.assign_free_workspace_subscription() from public,anon,authenticated;
drop trigger if exists assign_free_workspace_subscription on public.workspaces;
create trigger assign_free_workspace_subscription after insert on public.workspaces for each row execute function private.assign_free_workspace_subscription();
insert into public.workspace_subscriptions(workspace_id,plan_id,status)
select w.id,p.id,'active' from public.workspaces w cross join public.billing_plans p where p.code='free' on conflict(workspace_id) do nothing;
create or replace function private.enforce_workspace_plan_limit()
returns trigger language plpgsql security definer set search_path='' as $$
declare wid uuid; plan_row public.billing_plans%rowtype; sub_row public.workspace_subscriptions%rowtype; used_count bigint; cap integer; resource_label text;
begin
 wid:=coalesce(new.workspace_id,(select p.workspace_id from public.profiles p where p.id=new.id));
 select * into sub_row from public.workspace_subscriptions s where s.workspace_id=wid;
 if found then select * into plan_row from public.billing_plans p where p.id=sub_row.plan_id; end if;
 if not found then raise exception 'Workspace subscription is not configured'; end if;
 if sub_row.status not in ('active','trialing') then raise exception 'Workspace subscription is not active'; end if;
 if tg_table_name='customers' then cap:=plan_row.max_customers;resource_label:='customer';
 elsif tg_table_name='leads' then cap:=plan_row.max_leads;resource_label:='lead';
 elsif tg_table_name='profiles' then cap:=plan_row.max_staff;resource_label:='staff member';
 else return new; end if;
 if tg_table_name='profiles' then select count(*) into used_count from public.profiles p where p.workspace_id=wid and p.is_active=true;
 elsif tg_table_name='customers' then select count(*) into used_count from public.customers c where c.workspace_id=wid;
 else select count(*) into used_count from public.leads l where l.workspace_id=wid; end if;
 if used_count>=cap then raise exception 'Your % plan limit of % %s has been reached. Upgrade your plan to add more.',plan_row.name,cap,resource_label using errcode='23514'; end if;
 return new;
end; $$;
revoke all on function private.enforce_workspace_plan_limit() from public,anon,authenticated;
drop trigger if exists enforce_customer_plan_limit on public.customers;
create trigger enforce_customer_plan_limit before insert on public.customers for each row execute function private.enforce_workspace_plan_limit();
drop trigger if exists enforce_lead_plan_limit on public.leads;
create trigger enforce_lead_plan_limit before insert on public.leads for each row execute function private.enforce_workspace_plan_limit();
drop trigger if exists enforce_staff_plan_limit on public.profiles;
create trigger enforce_staff_plan_limit before insert on public.profiles for each row execute function private.enforce_workspace_plan_limit();
create table if not exists private.billing_events(
 event_id text primary key,
 event_type text not null,
 processed_at timestamptz,
 last_error text,
 created_at timestamptz not null default now()
);
alter table private.billing_events enable row level security;
revoke all on private.billing_events from public,anon,authenticated;
grant all on private.billing_events to service_role;
