-- 6414 (REQ-993, Abbas Dec 11): "When looking at a request or offer or a lead, it should be very easy to open up the renter profile so you can
-- see all previous interactions with that person." Every staff role opens it from a request, an offer or a lead, so Sales may read the renter
-- record like customer service does, by the link on their own requests, offers and leads: the same window rule applies (app.renter_view refuses a
-- renter outside it), and Sales still has no search for renters and cannot open one with a reason.
-- SCHEMA_MARKER 6414.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6414: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.gap_va_read(uuid,text,jsonb)'::regprocedure,
  $o$when 'renter' then
    if v_fn not in ('cs', 'finance', 'fleet') then$o$,
  $n$when 'renter' then
    if v_fn not in ('cs', 'finance', 'fleet', 'sales') then$n$);

-- the requests and offers list carries the renter's id, so a row opens the renter profile in one tap
alter function app.admin_requests(uuid, jsonb) rename to admin_requests_pre6414;
create function app.admin_requests(p_admin uuid, p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(case when b.renter_id is null then x else x || jsonb_build_object('renter_id', b.renter_id) end order by n), '[]'::jsonb)
    from jsonb_array_elements(app.admin_requests_pre6414(p_admin, p)) with ordinality t(x, n)
    left join bookings b on b.id = case when (x ->> 'id') ~ '^[0-9a-f-]{36}$' then (x ->> 'id')::uuid end
$$;
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
select pg_temp.copy_grants('app.admin_requests(uuid, jsonb)'::regprocedure, 'app.admin_requests_pre6414(uuid, jsonb)'::regprocedure);
