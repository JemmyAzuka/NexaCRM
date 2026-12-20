-- Restrict the legacy RPC that could assign elevated workspace roles.
-- New workspaces are created only by the trusted auth.users signup trigger.
do $$
begin
  if to_regprocedure('public.create_workspace(text)') is not null then
    revoke all on function public.create_workspace(text) from public, anon, authenticated;
  end if;
end
$$;

-- The active RLS helper functions are kept in the non-exposed private schema.
-- This migration also documents the final grants expected by the application.
grant usage on schema private to authenticated;
grant execute on function private.current_workspace_id() to authenticated;
grant execute on function private.current_member_role() to authenticated;
grant execute on function private.can_manage_finance() to authenticated;
revoke all on function private.current_workspace_id() from public, anon;
revoke all on function private.current_member_role() from public, anon;
revoke all on function private.can_manage_finance() from public, anon;
