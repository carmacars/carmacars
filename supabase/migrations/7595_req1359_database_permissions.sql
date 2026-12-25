-- REQ-1359: a signed-in session reads through its row rules and writes only through functions.
-- The website and the app write through functions that check who asks and what they may do. The direct insert and
-- update rights of migration 0012 (and later ones) are not used by either, so they end here. The row rules stay as a second line.
revoke insert, update on all tables in schema public from authenticated;
alter default privileges in schema public revoke insert, update on tables from authenticated;

-- REQ-1359: the code of the authenticator app, 10 tries in 15 minutes for one person (the website and the app ask first).
create or replace function public.server_two_step_allowed(p_user uuid) returns boolean
language sql security definer set search_path = public, app, pg_temp as $$
  select app.rate_limit('two_step:' || p_user::text, 10, interval '15 minutes')
$$;
revoke all on function public.server_two_step_allowed(uuid) from public, anon, authenticated;
grant execute on function public.server_two_step_allowed(uuid) to service_role;

-- REQ-1359: Program settings are read by an Admin session; staff screens get the values they need from functions.
drop policy if exists staff_read on public.program_settings;

-- REQ-1359: a text cell of a statement file that starts like a formula stays text (the same rule as csvCell on the website).
create or replace function app.csv_field(p text) returns text
language sql immutable as $$
  select case when q is null then '' when q ~ '[",\r\n]' then '"' || replace(q, '"', '""') || '"' else q end
    from (select case when p ~ '^[=+@\t\r]' or (p ~ '^-' and p !~ '^-?[0-9]+([.][0-9]+)?$') then '''' || p else p end as q) c
$$;
