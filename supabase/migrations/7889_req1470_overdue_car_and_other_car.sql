-- 7889 (REQ-1470, the owner, Dec 27): "requests that are coming in, aren't being auto-responded to with the whole flow of code, website AI,
-- and then agent... The only car you can put them in is whatever car would be coming back."
-- 1. A car that is late coming back blocks only pickups of the next 14 days. It blocked every date, so a request for March got no offer.
-- 2. A pickup within 7 days is offered, by code or by an agent, only on a car we can see: it came back in the last 30 days, or it is due back
--    before the pickup. An empty calendar does not show that. A person still offers any car.
-- 3. When the asked car cannot be offered, code sends the offer on another car: enough seats, the renter's age, at most 15% more.
-- 4. Code also offers cars whose instant booking is off (the 01 Motors cars). An offer is not an instant booking.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7889: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1.
select pg_temp.patch_fn('app.vehicle_is_available(uuid,timestamptz,timestamptz,uuid)'::regprocedure,
  $q$if p_to is not null and p_to > now() and$q$, $q$if p_to is not null and p_to > now() and p_from < now() + interval '14 days' and$q$);
select pg_temp.patch_fn('app.vehicle_blocker(uuid,timestamptz,timestamptz,uuid)'::regprocedure,
  $q$and p_to > now() then$q$, $q$and p_to > now() and p_from < now() + interval '14 days' then$q$);

-- 2.
create function app.car_with_us(p_vehicle uuid, p_pickup timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from vehicles v where v.id = p_vehicle and v.status <> 'out_of_service')
     and (p_pickup > now() + interval '7 days'
      or app.car_out_blocker(p_vehicle) is null
         and exists (select 1 from bookings b where b.vehicle_id = p_vehicle and not coalesce(b.is_placeholder, false)
               and (b.status = 'on_rent' and b.return_at between now() and p_pickup
                    or b.status in ('returned', 'closed') and b.checked_in_at between now() - interval '30 days' and now())))
$$;

-- 18 to 20 at the pickup, the renter or a driver on the booking
create function app.booking_young(p_booking uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(bool_or(coalesce(x.dob > (app.local_date(b.pickup_at) - interval '21 years')::date, true)), true)
    from bookings b cross join lateral (
      select r.date_of_birth as dob from renters r where r.id = b.renter_id
      union all select d.date_of_birth from booking_drivers bd join drivers d on d.id = bd.driver_id where bd.booking_id = b.id) x
   where b.id = p_booking
$$;

create function app.cars_to_offer(p_pickup timestamptz, p_return timestamptz, p_seats integer default null, p_young boolean default false)
returns table (vehicle_id uuid, class text, total_cents bigint)
language sql volatile security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select l.vehicle_id, l.class::text, (app.price_quote(l.vehicle_id, p_pickup, p_return, '{}'::jsonb) ->> 'total_cents')::bigint
    from public_vehicle_listings l join vehicles v on v.id = l.vehicle_id
   where not coalesce(v.is_sample, false) and v.rentalcover_mode is distinct from 'off'
     and (p_seats is null or l.seats >= p_seats) and (not p_young or l.allows_18_to_20)
     and (v.exit_date is null or app.local_date(p_return) <= v.exit_date)
     and app.vehicle_bookable(v.id) and not app.offer_held(v.id) and app.car_with_us(v.id, p_pickup)
     and app.vehicle_is_available(v.id, p_pickup, p_return)
$$;

-- at the send, for an agent; the refusal names the cars to offer
select pg_temp.patch_fn('app.send_offer(uuid,uuid,text,timestamptz)'::regprocedure, $q$  if b.booking_type <> 'owner' and b.bill_to = 'renter' and exists$q$, $q$  -- 7889
  if exists (select 1 from agent_roles r where r.user_id = p_sent_by) and not app.car_with_us(b.vehicle_id, b.pickup_at) then
    raise exception 'We cannot see that this car is with us for the pickup. Offer one of these: %', coalesce((select string_agg(app.vehicle_name(c.vehicle_id), ', ')
      from app.cars_to_offer(b.pickup_at, b.return_at, (select l.seats from vehicle_listings l where l.vehicle_id = b.vehicle_id limit 1), app.booking_young(b.id)) c), 'none is free, hand back') using errcode = '23514';
  end if;
  if b.booking_type <> 'owner' and b.bill_to = 'renter' and exists$q$);

-- 4. only inside app.request_auto_offer
select pg_temp.patch_fn('app.request_instant_path(uuid,boolean)'::regprocedure, $q$when not app.vehicle_instant_ok(b.vehicle_id) or$q$,
  $q$when not (app.vehicle_instant_ok(b.vehicle_id) or current_setting('app.auto_offer', true) = b.id::text and not app.offer_held(b.vehicle_id)
                   and exists (select 1 from vehicles v join owners o on o.id = v.owner_id where v.id = b.vehicle_id and o.instant_book_off and not coalesce(v.is_sample, false)
                                 and v.status not in ('onboarding', 'exited', 'total_loss', 'declined'))) or$q$);

-- 3.
create function app.request_other_car(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare b bookings; v_asked vehicles; v_total bigint; v_car uuid; v_by uuid; w jsonb; v_version integer;
begin
  select * into b from bookings where id = p_booking;
  select * into v_asked from vehicles where id = b.vehicle_id;
  select user_id into v_by from agent_roles where role = 'sales';
  v_total := (app.price_quote(b.vehicle_id, b.pickup_at, b.return_at, '{}'::jsonb) ->> 'total_cents')::bigint;
  select c.vehicle_id into v_car
    from app.cars_to_offer(b.pickup_at, b.return_at, (select l.seats from vehicle_listings l where l.vehicle_id = b.vehicle_id limit 1),
           app.booking_young(b.id)) c
   where c.vehicle_id <> b.vehicle_id and c.total_cents <= v_total * 1.15
   order by (c.class = v_asked.class::text) desc, abs(c.total_cents - v_total), c.vehicle_id limit 1;
  if v_car is null or v_by is null then return jsonb_build_object('offered', false, 'reason', 'No other car fits'); end if;
  begin
    perform app.adjust_booking(b.id, v_by, jsonb_build_object('vehicle_id', v_car), 'The asked car cannot be offered for these dates: the site offers another car (7889)');
    w := app.request_instant_path(b.id);
    if coalesce(w ->> 'state', '') not in ('ready', 'todo', 'checking') then raise exception '%', coalesce(w ->> 'reason', 'not ready'); end if;
    v_version := app.issue_offer(b.id, null, format('The %s is not available for your dates. The %s is, so this offer is for that car. Approve, sign and pay to book it. First to pay gets it.',
      app.vehicle_name(b.vehicle_id), app.vehicle_name(v_car)), null);
  exception when others then
    return jsonb_build_object('offered', false, 'reason', sqlerrm);   -- the request keeps the asked car
  end;
  return jsonb_build_object('offered', true, 'offer_version', v_version, 'other_car', v_car);
end $$;

create or replace function app.request_auto_offer(p_booking uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare b bookings; w jsonb; v_version integer;
begin
  select * into b from bookings where id = p_booking for update skip locked;
  if b.id is null or b.status <> 'requested' then return jsonb_build_object('offered', false, 'reason', 'Not a standard request'); end if;
  if app.booking_is_test(b.id) then return jsonb_build_object('offered', false, 'reason', 'Test booking'); end if;
  if b.coverage_option is distinct from 1 and b.coverage_option is distinct from 2
     and exists (select 1 from vehicles v where v.id = b.vehicle_id and v.rentalcover_mode = 'off') then
    return jsonb_build_object('offered', false, 'reason', 'This car needs the renter''s own insurance or card coverage');
  end if;
  if app.offer_held(b.vehicle_id) or not app.car_with_us(b.vehicle_id, b.pickup_at) or not coalesce(app.vehicle_bookable(b.vehicle_id), false)
     or not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id) then
    perform set_config('app.auto_offer', b.id::text, true);
    w := app.request_other_car(b.id);
  else
    w := app.request_to_instant(b.id);   -- the profile is complete: an instant booking, as before
    if (w ->> 'instant')::boolean then return jsonb_build_object('offered', true, 'offer_version', w -> 'offer_version'); end if;
    perform set_config('app.auto_offer', b.id::text, true);   -- after it: a car whose instant booking is off stays an offer
    w := app.request_instant_path(b.id);
    if coalesce(w ->> 'state', '') not in ('ready', 'todo', 'checking') then
      w := jsonb_build_object('offered', false, 'reason', w ->> 'reason');
    else
      begin
        v_version := app.issue_offer(b.id, null, 'The car is free for your dates. Approve, sign and pay to book it. First to pay gets it.', null);
        w := jsonb_build_object('offered', true, 'offer_version', v_version);
      exception when others then
        w := jsonb_build_object('offered', false, 'reason', sqlerrm);
      end;
    end if;
  end if;
  perform set_config('app.auto_offer', '', true);
  if (w ->> 'offered')::boolean then
    update tasks set status = 'done', completed_at = now(), completion_note = 'The site sent the offer by itself (7875)'
     where booking_id = b.id and task_type = 'booking_request' and status in ('open', 'in_progress', 'waiting');
  end if;
  return w;
end $$;

revoke all on function app.car_with_us(uuid, timestamptz), app.booking_young(uuid), app.cars_to_offer(timestamptz, timestamptz, integer, boolean), app.request_other_car(uuid) from public, anon, authenticated;
grant execute on function app.car_with_us(uuid, timestamptz), app.booking_young(uuid), app.cars_to_offer(timestamptz, timestamptz, integer, boolean), app.request_other_car(uuid) to service_role;
