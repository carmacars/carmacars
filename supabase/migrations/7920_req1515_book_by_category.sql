-- REQ-1515 (the owner, Dec 31): "it'll just be like sedan, and then we pick a sedan for you, like an economy sedan. Kind of like how
-- Enterprise does it." The renter picks a type and dates and sees the price; the rules below pick the car, for the website, the app and staff:
-- our own cars first, a 01 Motors car only when ours are all booked (the owner, Dec 29), then any other, the cheapest that is free.
-- If that car is lost before it is paid, the request moves to another car of the type at the same price.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7920: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
-- a layer of a function has another name on a fresh database than on the live one: it is found by its text
create or replace function pg_temp.patch_layer(p_name text, p_old text, p_new text) returns void language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like p_name || '%' and strpos(p.prosrc, p_old) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7920: % functions named % hold the text: %', coalesce(cardinality(v), 0), p_name, left(p_old, 80); end if;
  perform pg_temp.patch_fn(v[1], p_old, p_new);
end $$;

-- ------------------------------------------------------------------ 1. the types, and which cars are in each
create function app.car_types() returns table (code text, label text, sort integer)
language sql immutable set search_path = public, app, pg_temp as $$
  values ('economy_sedan', 'Economy sedan', 10), ('suv', 'SUV', 20), ('suv_7', '7-seat SUV', 30), ('pickup', 'Pickup truck', 40), ('van', 'Van', 50),
         ('luxury_sedan', 'Luxury sedan', 60), ('luxury_suv', 'Luxury SUV', 70), ('convertible', 'Convertible', 80), ('coupe', 'Coupe', 90), ('exotic', 'Exotic', 100) $$;

create function app.car_in_type(p_vehicle uuid, p_type text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((
    select case p_type
             when 'economy_sedan' then body @> '{sedan}' and main in ('economy', 'standard', 'sedan')
             when 'suv' then body @> '{suv}' and main in ('economy', 'standard', 'suv')
             when 'suv_7' then body @> '{suv}' and seats >= 7 and main not in ('luxury', 'exotic')
             when 'pickup' then body @> '{pickup}' and main <> 'exotic'
             when 'van' then body @> '{van}'
             when 'luxury_sedan' then body @> '{sedan}' and main in ('premium', 'luxury')
             when 'luxury_suv' then body @> '{suv}' and main in ('premium', 'luxury')
             when 'convertible' then body @> '{convertible}' and main <> 'exotic'
             when 'coupe' then body @> '{coupe}' and not body @> '{convertible}' and main <> 'exotic'
             when 'exotic' then main = 'exotic' end
      from (select v.class::text as main, array(select l.class_code from vehicle_class_links l where l.vehicle_id = v.id) || v.class::text as body,
                   coalesce((select l.seats from vehicle_listings l where l.vehicle_id = v.id limit 1), 0) as seats
              from vehicles v where v.id = p_vehicle) c), false) $$;

-- the cars of a type that can be given to a renter, the tier first. No dates: every car that can be booked at all.
-- p_sure: only cars an offer can go out on by itself (never one booked by request, or one that is not with us).
create function app.car_type_cars(p_type text, p_pickup timestamptz default null, p_return timestamptz default null, p_young boolean default false, p_ignore uuid default null, p_sure boolean default false)
returns table (vehicle_id uuid, tier integer, daily_cents bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.vehicle_id, case app.vehicle_supply_group(v.id) when 'ours' then 1 when 'o1_motors' then 2 else 3 end, l.daily_rate_cents
    from public_vehicle_listings l join vehicles v on v.id = l.vehicle_id
   where not coalesce(v.is_sample, false) and v.status not in ('out_of_service', 'exited', 'total_loss', 'declined') and v.rentalcover_mode is distinct from 'off'
     and l.daily_rate_cents > 0 and app.car_in_type(v.id, p_type)
     and (v.status <> 'onboarding' or exists (select 1 from bookings b where b.vehicle_id = v.id and b.status in ('on_rent', 'returned', 'closed')))   -- as app.vehicle_instant_ok
     and (not p_young or l.allows_18_to_20) and app.vehicle_bookable(v.id) and not app.offer_held(v.id)
     and (p_pickup is null or (v.exit_date is null or app.local_date(p_return) <= v.exit_date)
          and (v.supply_type is not distinct from 'partner' or app.car_with_us(v.id, p_pickup))
          and app.vehicle_is_available(v.id, p_pickup, p_return, p_ignore))
     and (not p_sure or app.vehicle_instant_ok(v.id) and app.car_with_us(v.id, p_pickup)) $$;

-- the one we pick: the best tier, then the lowest total for these dates and options, then the car that has sat the longest
create function app.car_type_pick(p_type text, p_pickup timestamptz, p_return timestamptz, p_options jsonb default '{}') returns jsonb
language sql stable security definer set search_path = public, app, pg_temp set jit = off as $$
  with c as materialized (
    select * from app.car_type_cars(p_type, p_pickup, p_return, exists (select 1 from jsonb_array_elements(
             case when jsonb_typeof(p_options -> 'drivers') = 'array' then p_options -> 'drivers' else '[]' end) d where d ->> 'age_band' = '18_to_20'))),
  q as materialized (
    select t.vehicle_id, app.price_quote(t.vehicle_id, p_pickup, p_return, coalesce(p_options, '{}') - 'rentalcover_quote_id') as quote
      from (select * from c where tier = (select min(tier) from c) order by daily_cents, vehicle_id limit 8) t)
  select jsonb_build_object('vehicle_id', q.vehicle_id, 'total_cents', (q.quote ->> 'total_cents')::bigint, 'billable_days', (q.quote ->> 'billable_days')::integer)
    from q where (q.quote ->> 'total_cents')::bigint > 0
   order by (q.quote ->> 'total_cents')::bigint,
            (select max(b.return_at) from bookings b where b.vehicle_id = q.vehicle_id and b.status in ('on_rent', 'returned', 'closed')) nulls first, q.vehicle_id limit 1 $$;

-- what the website and the app show: every type with its price, or in plain words that it has none. state: free, taken (not on these dates), none
create function app.car_type_prices(p_pickup timestamptz default null, p_return timestamptz default null, p_options jsonb default '{}', p_type text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t record; p jsonb; v_from record; r jsonb; v_out jsonb := '[]';
begin
  perform app.public_rate_check('search');
  if p_pickup is not null then
    if p_return is null or p_return <= p_pickup then raise exception 'The return must be after the pickup' using errcode = '22023'; end if;
    if public.calc_billable_days(p_pickup, p_return) > app.max_rental_days_now() then
      raise exception 'A booking is 1 to % days. Shorten the dates.', app.max_rental_days_now() using errcode = '22023';
    end if;
  end if;
  for t in select * from app.car_types() x where p_type is null or x.code = p_type order by x.sort loop
    p := case when p_pickup is not null then app.car_type_pick(t.code, p_pickup, p_return, p_options) end;
    select c.vehicle_id, c.daily_cents into v_from from app.car_type_cars(t.code) c order by c.tier, c.daily_cents, c.vehicle_id limit 1;
    r := app.public_listing_row(coalesce((p ->> 'vehicle_id')::uuid, v_from.vehicle_id));
    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('code', t.code, 'label', t.label,
      'state', case when p is not null or p_pickup is null and v_from.vehicle_id is not null then 'free' when v_from.vehicle_id is not null then 'taken' else 'none' end,
      'from_cents', v_from.daily_cents, 'total_cents', p -> 'total_cents', 'days', p -> 'billable_days', 'vehicle_id', r -> 'vehicle_id', 'slug', r -> 'slug',
      'car', case when r is not null then concat_ws(' ', r ->> 'year', r ->> 'make', r ->> 'model') end, 'seats', r -> 'seats', 'photo', r #> '{cover,path}')));
  end loop;
  return v_out;
end $$;
create function public.car_type_prices(p_pickup timestamptz default null, p_return timestamptz default null, p_options jsonb default '{}', p_type text default null) returns jsonb
language sql set search_path = public, app as $$ select app.car_type_prices(p_pickup, p_return, p_options, p_type) $$;

-- ------------------------------------------------------------------ 2. the type stays with the booking
create function app.booking_type_label(b bookings) returns text
language sql stable set search_path = public, app, pg_temp as $$ select t.label from app.car_types() t where t.code = b.request_details ->> 'category' $$;

-- the car this booking can move to: the same type, one like the car it has, or a better one (as many seats, not a lower day rate)
create function app.car_type_keeps(b bookings, p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.request_details ->> 'category' is null or p_vehicle = b.vehicle_id or app.car_in_type(p_vehicle, b.request_details ->> 'category') or app.car_comparable(b.vehicle_id, p_vehicle)
      or coalesce((select n.daily_rate_cents >= greatest(b.daily_rate_cents, o.daily_rate_cents) and coalesce(n.seats, 0) >= coalesce(o.seats, 0)
                     from public_vehicle_listings n left join public_vehicle_listings o on o.vehicle_id = b.vehicle_id where n.vehicle_id = p_vehicle), false) $$;

create function app.car_lost(b bookings) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.offer_held(b.vehicle_id) or not coalesce(app.vehicle_bookable(b.vehicle_id), false) or not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id)
      or app.vehicle_supply_group(b.vehicle_id) = 'ours' and not app.car_with_us(b.vehicle_id, b.pickup_at) $$;

-- another car of the type at the price this booking has (its own rates stay). A car that would cost more in the end, a delivery fee for example, is passed over.
create function app.car_type_move(p_booking uuid, p_sure boolean) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings; a bookings; c record; v_old text;
begin
  select * into b from bookings where id = p_booking for update;
  if b.request_details ->> 'category' is null or b.status not in ('requested', 'offered') or b.bill_to <> 'renter' then return false; end if;
  v_old := coalesce(b.request_details ->> 'category_first_car', app.vehicle_name(b.vehicle_id));
  for c in select x.vehicle_id from app.car_type_cars(b.request_details ->> 'category', b.pickup_at, b.return_at, app.booking_young(b.id), b.id, p_sure) x
            where x.vehicle_id <> b.vehicle_id order by x.tier, x.daily_cents, x.vehicle_id limit 8 loop
    begin
      if b.status = 'offered' then   -- a sent offer locks the car: the new offer replaces it
        update booking_offers set status = 'withdrawn', responded_at = now(), response_note = 'The car is not free any more: the site picked another of the type' where booking_id = b.id and status in ('sent', 'approved');
        update bookings set status = 'requested' where id = b.id;
      end if;
      update bookings set vehicle_id = c.vehicle_id, request_details = request_details || jsonb_build_object('category_moved', true, 'category_first_car', v_old) where id = b.id;
      perform app.sync_booking_price(b.id);
      select * into a from bookings where id = b.id;
      if a.total_due_at_booking_cents > b.total_due_at_booking_cents or a.deposit_cents > b.deposit_cents then raise exception 'costs more'; end if;
      perform app.log_booking_event(b.id, 'car_changed', b.status::text, b.status::text, b.current_offer_version,
        format('Booked by type (%s): the %s is not free any more, so the site picked the %s at the same price', app.booking_type_label(b), app.vehicle_name(b.vehicle_id), app.vehicle_name(c.vehicle_id)),
        null, 'system', jsonb_build_object('from_vehicle_id', b.vehicle_id, 'to_vehicle_id', c.vehicle_id));
      return true;
    exception when others then   -- the next car
      raise debug 'car_type_move %: %', b.booking_number, sqlerrm;
    end;
  end loop;
  return false;
end $$;

create function app.car_type_offer_words(p_booking uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select format('You booked by type: %s. The %s is not free any more, so we picked the %s for you at the same price. Approve, sign and pay to book it. First to pay gets it.',
                lower(left(app.booking_type_label(b), 1)) || substr(app.booking_type_label(b), 2), b.request_details ->> 'category_first_car', app.vehicle_name(b.vehicle_id))
    from bookings b where b.id = p_booking and b.request_details ? 'category_moved' $$;

-- every minute: an offer on a car that was lost, and a payment that came second, get another car of the type at once. None left: the agents' To do stays as before.
create function app.car_type_keep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x record; n integer := 0;
begin
  for x in select b.id, b.booking_number, b.status from bookings b join renters r on r.id = b.renter_id
            where b.request_details ? 'category' and b.pickup_at > p_now and b.bill_to = 'renter' and not app.booking_is_test(b.id) and not app.booking_is_insurer_request(b.id)
              and (b.status = 'offered' or b.status = 'requested' and exists (select 1 from tasks t where t.booking_id = b.id and t.task_type = 'reoffer_booking' and t.status in ('open', 'in_progress', 'waiting')))
              and not app.person_only(r.email, r.mobile) and not exists (select 1 from request_claims c where c.booking_id = b.id and c.expires_at > p_now)
              and not app.booking_money_in(b) and app.car_lost(b)
            order by b.pickup_at limit 20 loop
    begin
      if app.car_type_move(x.id, true) then
        perform app.issue_offer(x.id, null, app.car_type_offer_words(x.id), null);
        update tasks set status = 'done', completed_at = now(), completion_note = 'The site moved it to another car of the type at the same price (7920)'
         where booking_id = x.id and task_type = 'reoffer_booking' and status in ('open', 'in_progress', 'waiting');
        n := n + 1;
      end if;
    exception when others then raise warning 'by type: % keeps its car: %', x.booking_number, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------ 3. a type that runs empty: one To do, closed when it has a car again
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('car_type_empty', 'fleet', 'A type of car has none to book', 'high', 'none', null,
   'REQ-1515: renters who book by type see that we have none. We have cars of this type, and none of them can be booked.', 'person', 'Closes by itself when a car of the type can be booked again', null);
create function app.car_type_check() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t record; v_has boolean; v_cars text; n integer := 0;
begin
  for t in select * from app.car_types() loop
    v_has := exists (select 1 from app.car_type_cars(t.code));
    if v_has then
      update tasks set status = 'done', completed_at = now(), completion_note = 'A car of this type can be booked again (7920)'
       where task_type = 'car_type_empty' and dedupe_key like 'car_type_empty:' || t.code || ':%' and status in ('open', 'in_progress', 'waiting');
      continue;
    end if;
    select string_agg(app.vehicle_name(v.id), ', ' order by v.id) into v_cars from vehicles v
     where not coalesce(v.is_sample, false) and v.retired_at is null and v.status not in ('exited', 'total_loss', 'declined') and v.supply_type is distinct from 'partner' and app.car_in_type(v.id, t.code);
    continue when v_cars is null or exists (select 1 from tasks k where k.task_type = 'car_type_empty' and k.dedupe_key like 'car_type_empty:' || t.code || ':%' and k.status in ('open', 'in_progress', 'waiting'));
    perform app.raise_task(p_type => 'car_type_empty', p_title => format('No %s can be booked', t.label),
      p_detail => format('Renters who pick "%s" are told that we have none. Our cars of this type: %s. See what stops each one: its listing, its price, a repair or a hold on offers.', t.label, v_cars),
      p_dedupe => 'car_type_empty:' || t.code || ':' || app.local_date(now()));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------ 4. where it joins what is there
-- a request by type keeps the type, when the car sent with it is of that type. An insurer's rental has none.
select pg_temp.patch_fn('app.submit_booking_request(jsonb, inet, text, uuid)'::regprocedure, $o$  return v_out;
end$o$, $n$  update bookings x set request_details = x.request_details - 'category'   -- 7920
   where x.id = nullif(v_out ->> 'booking_id', '')::uuid and x.request_details ? 'category'
     and (v_ins is not null or not app.car_in_type(x.vehicle_id, x.request_details ->> 'category'));
  update bookings x set request_details = x.request_details || jsonb_build_object('category_label', app.booking_type_label(x))
   where x.id = nullif(v_out ->> 'booking_id', '')::uuid and x.request_details ? 'category' and not x.request_details ? 'category_label';
  return v_out;
end$n$);

-- a request by type whose car was lost moves to another of the type, then goes on as any request. Never to a dearer car.
select pg_temp.patch_fn('app.request_auto_offer(uuid)'::regprocedure, $o$  if app.offer_held(b.vehicle_id) or not app.car_with_us$o$,
  $n$  if b.request_details ? 'category' and app.car_lost(b) then   -- 7920
    if not app.car_type_move(b.id, true) then return jsonb_build_object('offered', false, 'reason', 'No other car of the type is free at this price'); end if;
    select * into b from bookings where id = p_booking;
  end if;
  if app.offer_held(b.vehicle_id) or not app.car_with_us$n$);
select pg_temp.patch_fn('app.request_auto_offer(uuid)'::regprocedure, $o$app.issue_offer(b.id, null, 'The car is free for your dates. Approve, sign and pay to book it. First to pay gets it.', null)$o$,
  $n$app.issue_offer(b.id, null, coalesce(app.car_type_offer_words(b.id), 'The car is free for your dates. Approve, sign and pay to book it. First to pay gets it.'), null)$n$);
select pg_temp.patch_fn('app.request_auto_offer(uuid)'::regprocedure, $o$    w := app.request_other_car(b.id);$o$,
  $n$    w := case when b.request_details ? 'category' then jsonb_build_object('offered', false, 'reason', 'A person confirms this car first') else app.request_other_car(b.id) end;   -- 7920$n$);
select pg_temp.patch_fn('app.request_to_instant(uuid)'::regprocedure, $o$app.issue_offer(b.id, null, 'Your profile is complete, so$o$,
  $n$app.issue_offer(b.id, null, coalesce(app.car_type_offer_words(b.id) || ' ', '') || 'Your profile is complete, so$n$);
-- its rates are the first car's: that is not a price change
select pg_temp.patch_fn('app.request_instant_path(uuid, boolean)'::regprocedure, $o$  if v_why is null then
    -- price unchanged$o$, $n$  if v_why is null and not coalesce(b.request_details ? 'category_moved', false) then
    -- price unchanged$n$);
select pg_temp.patch_fn('app.job_request_offers(timestamptz)'::regprocedure, $o$  return n;$o$, $n$  return n + app.car_type_keep(p_now);   -- 7920$n$);
select pg_temp.patch_fn('app.offers_on_cars_out(timestamptz)'::regprocedure, $o$  perform app.unsafe_checks(p_now);$o$, $n$  perform app.unsafe_checks(p_now);
  perform app.car_type_check();   -- 7920$n$);
-- an agent never moves a booking by type to a lower type. A person may, when the renter asked for it.
select pg_temp.patch_layer('booking_staff_edit', $o$  if v_car is not null and v_car <> b.vehicle_id then
$o$, $n$  if v_car is not null and v_car <> b.vehicle_id then
    if app.is_agent_user(p_by) and not app.car_type_keeps(b, v_car) then   -- 7920
      raise exception 'This renter booked by type: %. Choose another car of that type, or a better one, at the same price', app.booking_type_label(b) using errcode = '23514';
    end if;
$n$);
select pg_temp.patch_layer('adjust_booking', $o$  if v_vehicle <> b.vehicle_id or (b.booking_type = 'owner' and not v_owner) then$o$,
  $n$  if v_vehicle <> b.vehicle_id and app.is_agent_user(p_by) and not app.car_type_keeps(b, v_vehicle) then   -- 7920
    raise exception 'This renter booked by type: %. Choose another car of that type, or a better one, at the same price', app.booking_type_label(b) using errcode = '23514';
  end if;
  if v_vehicle <> b.vehicle_id or (b.booking_type = 'owner' and not v_owner) then$n$);
-- the request email says the type
select pg_temp.patch_layer('', $o$    return x || jsonb_build_object('insurance_replacement', false)$o$,
  $n$    return x || jsonb_build_object('car_type', coalesce((select app.booking_type_label(b) from bookings b where b.id = p_event.entity_id), '')) || jsonb_build_object('insurance_replacement', false)$n$);

revoke all on function app.car_types(), app.car_in_type(uuid, text), app.car_type_cars(text, timestamptz, timestamptz, boolean, uuid, boolean), app.car_type_pick(text, timestamptz, timestamptz, jsonb),
  app.booking_type_label(bookings), app.car_type_keeps(bookings, uuid), app.car_lost(bookings), app.car_type_move(uuid, boolean), app.car_type_offer_words(uuid), app.car_type_keep(timestamptz), app.car_type_check()
  from public, anon, authenticated;
grant execute on function app.car_types(), app.car_in_type(uuid, text), app.car_type_cars(text, timestamptz, timestamptz, boolean, uuid, boolean), app.car_type_pick(text, timestamptz, timestamptz, jsonb),
  app.booking_type_label(bookings), app.car_type_keeps(bookings, uuid), app.car_lost(bookings), app.car_type_move(uuid, boolean), app.car_type_offer_words(uuid), app.car_type_keep(timestamptz), app.car_type_check()
  to service_role;
revoke all on function app.car_type_prices(timestamptz, timestamptz, jsonb, text), public.car_type_prices(timestamptz, timestamptz, jsonb, text) from public;
grant execute on function app.car_type_prices(timestamptz, timestamptz, jsonb, text), public.car_type_prices(timestamptz, timestamptz, jsonb, text) to anon, authenticated, service_role;
