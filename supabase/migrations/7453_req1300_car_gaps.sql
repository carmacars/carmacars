-- 7453 (REQ-1300, Dec 24): one list of the cars with something missing (value, seats, plate, photos, rate, owner terms), filled in
--   place. Data health counted them on two lines, each car opened on its own page. The same rules decide who is on the list, the
--   same functions write the value and the plate; the seats get the person as their source, as the car page's confirm does.
create function app.car_gaps(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet')) then raise exception 'Only an Admin or Fleet sees this list' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', c.id, 'name', app.vehicle_name(c.id), 'plate', c.plate, 'published', c.published, 'gaps', to_jsonb(c.gaps))
                                    order by c.published desc, cardinality(c.gaps) desc, app.vehicle_name(c.id), c.id)
    from (select v.id, v.plate, l.id is not null as published, array_remove(array[
             case when app.vehicle_cover_value(v.id) ->> 'value_cents' is null then 'value' end,
             case when l.id is not null and coalesce(l.seats, 0) <= 0 then 'seats' end,
             case when l.id is not null and app.plate_missing(v.plate) and v.supply_type <> 'partner' then 'plate' end,
             case when l.id is not null and not exists (select 1 from vehicle_photos ph where ph.vehicle_id = v.id and ph.status = 'approved' and ph.is_public and ph.replaced_at is null) then 'photos' end,
             case when l.id is not null and not exists (select 1 from rate_cards rc where rc.vehicle_id = v.id and rc.effective_from <= now()
                                          and (rc.effective_to is null or rc.effective_to > now()) and rc.daily_rate_cents > 0) then 'rate' end,
             case when l.id is not null and app.vehicle_needs_terms(v.id) then 'terms' end], null) gaps
            from vehicles v left join lateral (select x.id, x.seats from vehicle_listings x where x.vehicle_id = v.id and x.status = 'published' order by x.created_at desc limit 1) l on true
           where not coalesce(v.is_sample, false) and v.retired_at is null and v.status not in ('exited', 'total_loss', 'declined')) c
   where cardinality(c.gaps) > 0), '[]'::jsonb);
end $$;
comment on function app.car_gaps(uuid) is 'Cars with a missing value, or on the site with no seats, plate, photos, rate or owner terms (7453, REQ-1300).';

create function app.car_gaps_fill(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := nullif(p ->> 'vehicle_id', '')::uuid;
  v_value bigint := nullif(p ->> 'black_book_value_cents', '')::bigint;
  v_seats integer := nullif(p ->> 'seats', '')::integer;
  v_plate text := nullif(btrim(coalesce(p ->> 'plate', '')), '');
  l vehicle_listings;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet')) then raise exception 'Only an Admin or Fleet fills a car''s details' using errcode = '42501'; end if;
  if v_value is null and v_seats is null and v_plate is null then raise exception 'Type at least one of the missing details' using errcode = '22023'; end if;
  if v_value is not null then
    if v_value < 100000 then raise exception 'Type the car''s value in dollars, 1,000 or more' using errcode = '22023'; end if;
    perform app.vehicle_value_set(p_by, jsonb_build_object('vehicle_id', v_id, 'black_book_value_cents', v_value));
  end if;
  if v_plate is not null then perform app.vehicle_plate_set(p_by, jsonb_build_object('vehicle_id', v_id, 'plate', v_plate)); end if;
  if v_seats is not null then
    if v_seats not between 2 and 9 then raise exception 'Choose the seats (2 to 9)' using errcode = '22023'; end if;
    select * into l from vehicle_listings x where x.vehicle_id = v_id and x.status = 'published' order by x.created_at desc limit 1 for update;
    if l.id is null then raise exception 'This car is not on the site: set the seats in its listing' using errcode = '23514'; end if;
    update vehicle_listings set seats = v_seats, spec_sources = coalesce(spec_sources, '{}'::jsonb)
             || jsonb_build_object('seats', jsonb_build_object('source', 'person', 'by', p_by, 'at', now())) where id = l.id;
    perform app.car_copy_again(v_id, 'specs');
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'vehicle_seats_set', 'vehicles', v_id::text, jsonb_build_object('seats', l.seats), jsonb_build_object('seats', v_seats));
  end if;
  return jsonb_build_object('vehicle_id', v_id);
end $$;
comment on function app.car_gaps_fill(uuid, jsonb) is 'Fills a car''s missing value, plate and seats from the one list (7453, REQ-1300).';
revoke all on function app.car_gaps(uuid) from public, anon, authenticated;
revoke all on function app.car_gaps_fill(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.car_gaps(uuid) to service_role;
grant execute on function app.car_gaps_fill(uuid, jsonb) to service_role;

do $do$
declare
  d text := pg_get_functiondef('app.door(uuid,text,text,text,jsonb)'::regprocedure);
  k text := E'AS $function$\nbegin\n';   -- the start of the door, whatever branch comes first (7602 put its own there)
begin
  if position(k in d) = 0 then raise exception '7453: the start of app.door was not found'; end if;
  execute overlay(d placing E'AS $function$\nbegin\n  if p_call in (''ops_read'', ''admin_read'', ''va_read'') and p_name = ''car_gaps'' then\n    perform app.door_begin(p_user, p_aal);\n    return app.car_gaps(p_user);\n  end if;\n'
    || E'  if p_call in (''ops_do'', ''admin_do'', ''va_do'') and p_name = ''car_gaps_fill'' then\n    if coalesce(p, ''{}''::jsonb) ? ''_va'' then perform set_config(''app.va_active'', coalesce(p ->> ''_va'', ''''), true); end if;\n    perform app.door_begin(p_user, p_aal);\n    return app.car_gaps_fill(p_user, coalesce(p, ''{}''::jsonb) - ''_va'');\n  end if;\n'
    from position(k in d) for length(k));
end $do$;

-- An alert may open the pages added on Dec 24: Missing details and a team member's page.
do $$
declare d text := pg_get_functiondef('app.alert_routes()'::regprocedure);
begin
  if position('''^/admin$'',' in d) = 0 then raise exception '7453: app.alert_routes has no ^/admin$ line'; end if;
  execute replace(d, '''^/admin$'',', '''^/admin$'', ''^/admin/car-gaps$'', ''^/admin/staff/[^/]+$'', ''^/staff/car-gaps$'',');
end $$;
