-- 7918 (REQ-1513, the owner, Dec 31): "We shouldn't allow instant booking on partner cars or sample cars". And: "Don't just fix it temporarily
-- or for now. I want a permanent fix so that these things never happen again."
-- A partner rents its cars elsewhere too, so a car that is free in our calendar can be gone. Until now a switch on the owner decided it, and a
-- new partner started with it on. Now the car itself decides it. This replaces point 4 of 7889 for a partner's car.
-- No booking is changed or cancelled here.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7918: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. the one rule: a partner's car (vehicles_partner_supply ties supply_type to partner_id) or a sample car
create function app.car_request_only(p_vehicle uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from vehicles v where v.id = p_vehicle and (coalesce(v.is_sample, false) or v.supply_type = 'partner'))
$$;

-- 2. what every screen, email and agent reads: Book instantly, Book right away, the filter on the cars page
select pg_temp.patch_fn('app.vehicle_instant_ok(uuid)'::regprocedure, $o$select coalesce((select not coalesce(v.is_sample, false) and$o$,
  $n$select not app.car_request_only(p_vehicle) and coalesce((select$n$);

-- 3. code sends no offer by itself on such a car, asked for or as the other car
select pg_temp.patch_fn('app.request_instant_path(uuid,boolean)'::regprocedure, $o$o.instant_book_off and not coalesce(v.is_sample, false)$o$,
  $n$o.instant_book_off and not app.car_request_only(v.id)$n$);
select pg_temp.patch_fn('app.request_other_car(uuid)'::regprocedure, $o$where c.vehicle_id <> b.vehicle_id and$o$,
  $n$where c.vehicle_id <> b.vehicle_id and not app.car_request_only(c.vehicle_id) and$n$);

-- 4. the tables refuse it too, whatever code asks for it later
create function app.booking_request_only_car() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if not coalesce(new.instant_book, false) or not app.car_request_only(new.vehicle_id) then return new; end if;
  if tg_op = 'UPDATE' then
    if coalesce(old.instant_book, false) then
      -- an instant booking that a person moves to such a car is an ordinary booking from then on; an older one on its own car stays as it is
      if new.vehicle_id is distinct from old.vehicle_id then new.instant_book := false; end if;
      return new;
    end if;
  end if;
  raise exception 'This car is booked by request: no instant booking on it (REQ-1513)' using errcode = '23514';
end $$;
create trigger bookings_request_only_car before insert or update of instant_book, vehicle_id on public.bookings
  for each row execute function app.booking_request_only_car();

-- the first offer of a booking needs a person or an agent (sent_by); a later version, made by a promo code for instance, follows one that somebody sent
create function app.offer_request_only_car() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if app.car_request_only(new.vehicle_id) and not exists (select 1 from booking_offers o where o.booking_id = new.booking_id) then
    raise exception 'This car is booked by request: a person or an agent sends its offer (REQ-1513)' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger booking_offers_request_only_car before insert on public.booking_offers
  for each row when (new.sent_by is null) execute function app.offer_request_only_car();

-- the car page says it too, as the fleet and the booking form do: it never did, so the page could not tell our own car from a partner's
select pg_temp.patch_fn('app.public_car_page(text)'::regprocedure, $o$jsonb_build_object('seo_mark',$o$,
  $n$jsonb_build_object('instant_book', coalesce((app.settings()).instant_book_repeat_enabled, false) and app.vehicle_instant_ok((r ->> 'vehicle_id')::uuid), 'seo_mark',$n$);

-- 5. the profile page promises an instant booking only for a request that can become one
select pg_temp.patch_fn('public.server_profile_missing(uuid)'::regprocedure, $o$jsonb_build_object('booking_number', b.booking_number)$o$,
  $n$jsonb_build_object('booking_number', b.booking_number, 'instant', app.vehicle_instant_ok(b.vehicle_id))$n$);
update reward_tier_perks set detail = 'Once your profile is complete and your ID is verified, book a car marked for instant booking without sending a request: it is yours at once, then you sign and pay.'
 where code = 'instant_book' and detail = 'Book without sending a request once your profile is complete and your ID is verified: the car is yours at once, then you sign and pay.';

-- 6. the owner page: an owner whose cars are all such cars has no switch to turn on
select pg_temp.patch_fn('app.door_pre5114(uuid,text,text,text,jsonb)'::regprocedure, $o$'instant_book_off', o.instant_book_off)$o$,
  $n$'instant_book_off', o.instant_book_off,
      'request_only', coalesce((select bool_and(app.car_request_only(v.id)) from vehicles v where v.owner_id = o.id), false))$n$);

-- 7. the monitor: one more line in the daily data health check, which tells the Admins when it changes
select pg_temp.patch_fn('app.data_health(timestamptz)'::regprocedure, $o$  return jsonb_set(jsonb_set(r, '{checks}', checks), '{issues}', to_jsonb(n));$o$,
  $n$  -- 7918
  select coalesce(jsonb_agg(app.dh_item(b.id, b.booking_number || ': ' || app.vehicle_name(b.vehicle_id), '/admin/bookings/' || b.booking_number) order by b.pickup_at, b.id), '[]'::jsonb) into x
    from bookings b
   where b.status in ('offered', 'pending_payment', 'confirmed') and app.car_request_only(b.vehicle_id)
     and (b.instant_book or exists (select 1 from booking_offers o where o.booking_id = b.id and o.version = 1 and o.sent_by is null and o.vehicle_id = b.vehicle_id));
  s := app.dh_check('instant_request_only', 'Instant bookings on partner or sample cars', 'These cars are booked by request: check with the partner that the car is there', x, '/admin/bookings');
  n := n + (s ->> 'count')::integer;
  checks := checks || jsonb_build_array(s);
  return jsonb_set(jsonb_set(r, '{checks}', checks), '{issues}', to_jsonb(n));$n$);

revoke all on function app.car_request_only(uuid), app.booking_request_only_car(), app.offer_request_only_car() from public, anon, authenticated;
grant execute on function app.car_request_only(uuid), app.booking_request_only_car(), app.offer_request_only_car() to service_role;
