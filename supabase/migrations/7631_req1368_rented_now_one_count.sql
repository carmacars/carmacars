-- REQ-1368 (Abbas, Dec 24): the widget said 13 cars rented and more were. The widget counted cars by the car's own status, the
-- live map counted bookings and added confirmed ones past their pickup, and the Overview showed no count. One function now
-- counts bookings, and all three read it. A rental with no check-in recorded is a second figure, never added to the first.
create function app.rented_now(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
           -- insurance replacements, cars outside the fleet and cars past their return are bookings on rent like any other
           'on_rent', count(*) filter (where b.status = 'on_rent'),
           -- past pickup, no check-in recorded, and the car has not gone out again since (app.booking_is_out)
           'not_recorded', count(*) filter (where b.status = 'confirmed' and app.booking_is_out(b, p_now)))
    from bookings b
   where b.status in ('on_rent', 'confirmed') and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
     and not b.is_test and not app.booking_is_test(b.id)
$$;
revoke all on function app.rented_now(timestamptz) from public, anon, authenticated;
grant execute on function app.rented_now(timestamptz) to service_role;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'REQ-1368: % is not as expected', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the Admin overview's figures (the widget reads the same answer)
select pg_temp.patch_fn('app.admin_dashboard(uuid)'::regprocedure, $o$return d || jsonb_build_object('email', u,$o$, $n$return d || jsonb_build_object('rented', app.rented_now(now()), 'email', u,$n$);

-- the live map's figure
select pg_temp.patch_fn('app.live_map_pre0470(uuid,jsonb)'::regprocedure,
$o$    v := jsonb_set(v, '{kpi,on_rent_now}', to_jsonb((select count(*) from bookings b where b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
           and (b.status = 'on_rent' or (b.status = 'confirmed' and b.pickup_at <= now() and b.return_at > now())))));$o$,
$n$    v := jsonb_set(v, '{kpi}', (v -> 'kpi') || (select jsonb_build_object('on_rent_now', r -> 'on_rent', 'not_recorded', r -> 'not_recorded') from app.rented_now(now()) r));$n$);
