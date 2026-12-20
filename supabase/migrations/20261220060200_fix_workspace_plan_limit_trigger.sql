create or replace function private.enforce_workspace_plan_limit()
returns trigger language plpgsql security definer set search_path='' as $$
declare wid uuid; plan_row public.billing_plans%rowtype; sub_row public.workspace_subscriptions%rowtype; used_count bigint; cap integer; resource_label text;
begin
 wid:=new.workspace_id;
 select * into sub_row from public.workspace_subscriptions s where s.workspace_id=wid;
 if found then select * into plan_row from public.billing_plans p where p.id=sub_row.plan_id; end if;
 if sub_row.workspace_id is null or plan_row.id is null then raise exception 'Workspace subscription is not configured'; end if;
 if sub_row.status not in ('active','trialing') then raise exception 'Workspace subscription is not active'; end if;
 if tg_table_name='customers' then cap:=plan_row.max_customers;resource_label:='customer';
 elsif tg_table_name='leads' then cap:=plan_row.max_leads;resource_label:='lead';
 elsif tg_table_name='profiles' then cap:=plan_row.max_staff;resource_label:='staff member';
 else return new; end if;
 if tg_table_name='profiles' then select count(*) into used_count from public.profiles p where p.workspace_id=wid and p.is_active=true;
 elsif tg_table_name='customers' then select count(*) into used_count from public.customers c where c.workspace_id=wid;
 else select count(*) into used_count from public.leads l where l.workspace_id=wid; end if;
 if used_count>=cap then raise exception 'Your % plan limit of % % has been reached. Upgrade your plan to add more.',plan_row.name,cap,resource_label using errcode='23514'; end if;
 return new;
end; $$;
revoke all on function private.enforce_workspace_plan_limit() from public,anon,authenticated;
