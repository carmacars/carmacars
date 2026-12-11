-- 5993 (REQ-556, follows 5670): the website calls manager_invite_account through the database API (web/src/server/invite.ts),
-- which reaches only the public schema. 5670 made app.manager_invite_account but no public entry, so a manager's invite
-- failed with "function not found". This adds the same thin entry admin_invite_account has (0036): the app function
-- still checks that the caller is a manager.
create or replace function public.manager_invite_account(p_admin uuid, p jsonb) returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.manager_invite_account(p_admin, p) $$;
revoke all on function public.manager_invite_account(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.manager_invite_account(uuid, jsonb) to service_role;
