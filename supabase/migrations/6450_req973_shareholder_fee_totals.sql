-- REQ-973 (Mahad doc 2, edit 12): a shareholder owner sees every fee on their bookings, protection plan included.
-- Regular owners keep the privacy rule of 1830 (app.owner_redact hides the protection and young driver charges).
create or replace function app.owner_redact_for(p_by uuid, p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when exists (select 1 from owners o where o.user_id = p_by and o.is_shareholder) then p else app.owner_redact(p) end
$$;
revoke all on function app.owner_redact_for(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.owner_redact_for(uuid, jsonb) to service_role;

create or replace function public.owner_portal_home(p_by uuid) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$ select app.owner_redact_for(p_by, app.owner_portal_home(p_by)) $$;
create or replace function public.owner_portal_invoice(p_by uuid, p_number text) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$ select app.owner_redact_for(p_by, app.owner_portal_invoice(p_by, p_number)) $$;
create or replace function public.owner_portal_statement(p_by uuid, p_statement uuid) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$ select app.owner_redact_for(p_by, app.owner_portal_statement(p_by, p_statement)) $$;
create or replace function public.owner_portal_bookings(p_by uuid, p_from timestamptz default null, p_to timestamptz default null) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$ select app.owner_redact_for(p_by, app.owner_portal_bookings_json(p_by, p_from, p_to)) $$;
create or replace function public.owner_portal_month_to_date(p_by uuid, p_month date default null) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$ select app.owner_redact_for(p_by, app.owner_month_to_date(p_by, p_month)) $$;
