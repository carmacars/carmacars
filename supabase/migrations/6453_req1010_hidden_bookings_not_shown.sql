-- REQ-1010 (Abbas, Dec 11 2026): a booking hidden from the owner (an insurer rental, owner_view 'unavailable') must not show at all:
-- no "Unavailable" block on the calendar, list, car page, home or counts. It was shown as "Unavailable" (0156). The booking stays
-- in the database and still blocks the car's dates for new bookings; the owner portal reads simply do not return it.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.owner_portal_bookings_json(uuid, timestamptz, timestamptz) rename to owner_portal_bookings_json_pre6453;
create function app.owner_portal_bookings_json(p_by uuid, p_from timestamptz default null, p_to timestamptz default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb)
    from jsonb_array_elements(app.owner_portal_bookings_json_pre6453(p_by, p_from, p_to)) with ordinality t(x, n)
   where x ->> 'owner_view' is distinct from 'unavailable'
$$;
select pg_temp.copy_grants('app.owner_portal_bookings_json(uuid, timestamptz, timestamptz)'::regprocedure, 'app.owner_portal_bookings_json_pre6453(uuid, timestamptz, timestamptz)'::regprocedure);

-- the month to date lists rentals under way: the hidden ones are dropped there too
create or replace function public.owner_portal_month_to_date(p_by uuid, p_month date default null) returns jsonb
language sql stable security invoker set search_path = public, app, pg_temp as $$
  with m as (select app.owner_redact_for(p_by, app.owner_month_to_date(p_by, p_month)) j)
  select case when jsonb_typeof(j -> 'in_progress') = 'array'
              then jsonb_set(j, '{in_progress}', coalesce((select jsonb_agg(e) from jsonb_array_elements(j -> 'in_progress') e where e ->> 'status' is distinct from 'unavailable'), '[]'::jsonb))
              else j end
    from m
$$;
