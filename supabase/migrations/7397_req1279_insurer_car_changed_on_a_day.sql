-- 7397 (REQ-1279, owner Dec 22 2026): an insurance replacement on which the renter changed cars part way. CC-10858: the
-- renter drove the fleet Outlander until Dec 15 and another owner's car from Dec 15, and the insurer is billed for the
-- vehicle it authorized. 7261 could only say which one car the renter had since pickup, and Swap car (0020) stamps a swap
-- as happening now, so a change made days ago could not be recorded and one owner was credited for both cars' days.
--   * insurer_rental_update takes driven_from (with vehicle_id): the day the renter got that car. The rental keeps the
--     car it had until then; the days are shared by app.booking_segments (0025), which statements, the booking page and
--     toll matching already read. Without driven_from it stays 7261's correction: one car since pickup. Once the rental
--     has a car change, choosing the car it had before takes back the last change recorded on a day, and only that one: a
--     swap that really happened (Swap car) is never removed.
--   * A day alone counts from the pickup's time of day, so each car gets whole rental days.
--   * What the insurer pays never moves: the vehicle and the rate class authorized are pinned before the car changes.
--   * bookings.car_since: when the current car of a rental was handed over, when that was after pickup. The double-booking
--     rule reads the current car from then: another rental of that car that ended before the change is not an overlap.
-- No applied migration is edited: functions are replaced from their live definition.
set local check_function_bodies = off;

-- ================================================================ 1. the current car is held from the day it was handed over
alter table bookings add column if not exists car_since timestamptz;
comment on column bookings.car_since is 'REQ-1279 (7397): when the current car (vehicle_id) was handed over, when that was after pickup (a dated car change on an insurance replacement). Null: since pickup. Read by bookings_no_double_booking.';
alter table booking_vehicle_swaps add column if not exists dated boolean not null default false;
comment on column booking_vehicle_swaps.dated is 'REQ-1279 (7397): recorded afterwards on a day (insurer_rental_update driven_from). Only such a change can be taken back.';
alter table bookings drop constraint bookings_no_double_booking;
-- greatest and least keep the range valid when the pickup or the return is corrected later
alter table bookings add constraint bookings_no_double_booking
  exclude using gist (vehicle_id with =,
    tstzrange(least(greatest(coalesce(car_since, pickup_at), pickup_at), return_at), return_at, '[)') with &&)
  where (status in ('confirmed', 'on_rent') and blocks_calendar and overlap_override_at is null);

-- ================================================================ 2. the car changed on a day
-- an offer out for the car on these dates (from 7261, shared by both ways to change the car): a person decides
create function app.insurer_car_offer_clash(p_by uuid, p_booking uuid, p_from timestamptz) returns text[]
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_offers text;
begin
  select * into b from bookings where id = p_booking;
  if app.insurer_bypass(b) then return '{}'; end if;
  select string_agg(x.booking_number, ', ' order by x.pickup_at) into v_offers from bookings x
   where x.vehicle_id = b.vehicle_id and x.id <> b.id and x.status in ('offered', 'requested', 'tentative') and x.pickup_at < b.return_at and x.return_at > p_from;
  if v_offers is null then return '{}'; end if;
  perform app.raise_task(p_type => 'calendar_offer_clash',
    p_title => format('%s overlaps insurance replacement %s on the %s', v_offers, b.booking_number, app.vehicle_name(b.vehicle_id)),
    p_detail => format('The renter of %s drives the %s until %s. Withdraw or move %s, or give it another car.', b.booking_number, app.vehicle_name(b.vehicle_id),
                       to_char(b.return_at at time zone 'America/Toronto', 'Mon DD, YYYY HH12:MI AM'), v_offers),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_dedupe => 'insurer_car_driven_offer:' || b.id || ':' || b.vehicle_id, p_created_by => p_by);
  return array[format('overlaps %s (a customer service To do)', v_offers)];
end $$;
revoke all on function app.insurer_car_offer_clash(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.insurer_car_offer_clash(uuid, uuid, timestamptz) to service_role;

-- what really held, or still holds, a car from p_from to p_to: another rental on it (a rental that moved to another car since
-- counts until it moved), or a calendar block still to come. Time between trips is not asked of what already happened.
create function app.car_held_by(p_vehicle uuid, p_booking uuid, p_from timestamptz, p_to timestamptz) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(
    (select format('booking %s, %s to %s', x.booking_number, app.fmt_at(x.pickup_at), app.fmt_at(coalesce(x.checked_in_at, x.return_at))) from bookings x
      where x.vehicle_id = p_vehicle and x.id <> p_booking and x.blocks_calendar and x.status in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')
        and not app.unpaid_hold_over(x) and not app.booking_is_placeholder(x.id)
        and greatest(x.pickup_at, x.car_since) < p_to
        -- one still out holds the car past its planned return
        and coalesce(x.checked_in_at, case when x.status = 'on_rent' then greatest(x.return_at, now()) else x.return_at end) > p_from
      order by x.pickup_at limit 1),
    (select format('booking %s, until %s', x.booking_number, app.fmt_at(s.swapped_at)) from booking_vehicle_swaps s join bookings x on x.id = s.booking_id
      where s.from_vehicle_id = p_vehicle and x.id <> p_booking and x.blocks_calendar and x.status in ('on_rent', 'returned', 'closed')
        and s.swapped_at > greatest(p_from, x.pickup_at) and x.pickup_at < p_to
        -- the start of its days with this car: the change before, or the pickup
        and coalesce((select max(q.swapped_at) from booking_vehicle_swaps q where q.booking_id = x.id and q.swapped_at > x.pickup_at and q.swapped_at < s.swapped_at), x.pickup_at) < p_to
      order by s.swapped_at limit 1),
    (select format('a calendar block from %s', app.fmt_at(k.starts_at)) from vehicle_calendar_blocks k
      where p_to > now() and k.vehicle_id = p_vehicle and k.removed_at is null and k.booking_id is distinct from p_booking and k.source <> 'turnaround'
        and k.starts_at < p_to and (k.ends_at is null or k.ends_at > now()) order by k.starts_at limit 1)) $$;
revoke all on function app.car_held_by(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function app.car_held_by(uuid, uuid, timestamptz, timestamptz) to service_role;

-- a car change moves days between owners: the draft statements of every owner of the rental's cars are built again at once,
-- so none is approved with the old days. A held draft is not rebuilt by build_owner_statement: it refuses the change.
create function app.booking_drafts_rebuild(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare s record;
begin
  for s in select st.id, st.owner_id, st.statement_month, st.statement_number, st.held_at,
                  exists (select 1 from owner_statement_lines l where l.owner_statement_id = st.id and l.booking_id = p_booking) as shows_it
             from owner_statements st
            where st.status = 'draft' and coalesce(st.statement_number, '') not like 'MTD-%'
              and (st.owner_id in (select g.owner_id from app.booking_segments(p_booking) g)
                   or exists (select 1 from owner_statement_lines l where l.owner_statement_id = st.id and l.booking_id = p_booking))
            order by st.owner_id, st.statement_month loop
    if s.held_at is null then perform app.build_owner_statement(s.owner_id, s.statement_month, null);
    elsif s.shows_it then
      raise exception 'Owner statement % is held and shows this rental: an Admin releases or corrects it first', s.statement_number using errcode = '23514';
    end if;
  end loop;
end $$;
revoke all on function app.booking_drafts_rebuild(uuid) from public, anon, authenticated;
grant execute on function app.booking_drafts_rebuild(uuid) to service_role;

-- p: vehicle_id (the car the renter moved to), driven_from (a day, or a time), driven_reason (optional).
create function app.insurer_car_changed_on(p_by uuid, p_booking uuid, p jsonb) returns text[]
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_old vehicles;
  v_new vehicles;
  v_to uuid;
  v_raw text := btrim(coalesce(p ->> 'driven_from', ''));
  v_at timestamptz;
  v_last timestamptz;
  v_blocker text;
  v_changed text[] := '{}';
  v_reason text := coalesce(nullif(btrim(coalesce(p ->> 'driven_reason', '')), ''), 'The renter changed cars during the insurance replacement');
begin
  begin v_to := nullif(btrim(coalesce(p ->> 'vehicle_id', '')), '')::uuid;
  exception when others then raise exception 'vehicle_id: a car of the fleet (its id)' using errcode = '22023'; end;
  if v_to is null then raise exception 'vehicle_id: choose the car the renter moved to' using errcode = '22023'; end if;
  perform 1 from vehicles where id in ((select vehicle_id from bookings where id = p_booking), v_to) order by id for no key update;
  select * into b from bookings where id = p_booking for update;
  if b.status::text <> 'on_rent' then
    raise exception 'Booking % is %: a car change on a day is recorded while the rental is out', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  if v_to = b.vehicle_id then raise exception 'That is the car the rental already has' using errcode = '23514'; end if;
  begin
    v_at := case when v_raw ~ '^\d{4}-\d{2}-\d{2}$'
                 then (v_raw::date + (b.pickup_at at time zone 'America/Toronto')::time) at time zone 'America/Toronto'
                 else v_raw::timestamptz end;
  exception when others then raise exception 'driven_from: the day the renter got the car (yyyy-mm-dd)' using errcode = '22023'; end;
  if v_at <= b.pickup_at or v_at >= b.return_at then
    raise exception 'driven_from: between the pickup (%) and the return (%)', app.fmt_at(b.pickup_at), app.fmt_at(b.return_at) using errcode = '22023';
  end if;
  if v_at > now() then raise exception 'driven_from: a car change is recorded once it happened, not ahead' using errcode = '22023'; end if;
  select max(s.swapped_at) into v_last from booking_vehicle_swaps s where s.booking_id = b.id and s.swapped_at > b.pickup_at;
  if v_last >= v_at then raise exception 'driven_from: after the last car change (%)', app.fmt_at(v_last) using errcode = '22023'; end if;
  select * into v_old from vehicles where id = b.vehicle_id;
  select * into v_new from vehicles where id = v_to;
  if v_new.id is null or v_new.outside_fleet or v_new.retired_at is not null or coalesce(v_new.is_sample, false) then
    raise exception 'vehicle_id: not a car of the fleet' using errcode = 'P0002';
  end if;
  if v_old.outside_fleet then
    raise exception 'The rental is on a car typed in: first choose the car of the fleet it started with (no day), then record the change' using errcode = '23514';
  end if;
  -- days already on an owner's approved statement stay there: the change would take them back
  if exists (select 1 from owner_statement_lines l join owner_statements st on st.id = l.owner_statement_id
              where l.booking_id = b.id and l.vehicle_id = v_old.id and l.line_type = 'rental' and st.status not in ('void', 'draft')
              having sum(coalesce(l.earned_days, 0)) > (select sum(g.days) from app.booking_segments(b.id) g where g.vehicle_id = v_old.id)
                                                       - greatest(b.billable_days - app.whole_days_between(b.pickup_at, v_at), 0)) then
    raise exception 'The owner of the % was already credited for days after % on an approved statement: an Admin corrects that statement first', app.vehicle_name(v_old.id), app.fmt_at(v_at) using errcode = '23514';
  end if;
  -- the car is this renter's from that day: another rental, or a calendar block still to come, refuses it. Time between
  -- trips is not asked of a handover that already happened.
  if b.blocks_calendar then
    v_blocker := app.car_held_by(v_to, b.id, v_at, b.return_at);
    if v_blocker is not null then
      raise exception 'The % is taken on these dates (%): move that first', app.vehicle_name(v_to), v_blocker using errcode = '23P01';
    end if;
  end if;
  -- what the insurer authorized stays what it was: its paperwork and its rate never follow the new car
  if b.insurer_authorized_vehicle is null and b.insurer_authorized_class is null then
    update bookings set insurer_authorized_vehicle = left(app.vehicle_name(v_old.id), 120) where id = b.id;
    v_changed := v_changed || 'vehicle authorized'::text;
  end if;
  if b.insurer_authorized_class is null and b.insurer_rate_id is not null then
    update bookings set insurer_authorized_class = (select r.class_code from insurer_rates r where r.id = b.insurer_rate_id) where id = b.id;
  end if;
  insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, swapped_at, reason, approved_by, dated)
  values (b.id, v_old.id, v_to, v_at, v_reason, p_by, true);
  -- the booking's owner, split and price stay those of its first car (0025): the swap row carries the new car's
  perform set_config('app.car_change', b.id::text, true);
  update bookings set vehicle_id = v_to, car_since = v_at where id = b.id;
  perform set_config('app.car_change', '', true);
  update tracker_access_blocks set ends_at = greatest(v_at, starts_at) where booking_id = b.id and vehicle_id = v_old.id and ends_at is null;
  if found then
    insert into tracker_access_blocks (vehicle_id, booking_id, reason, starts_at) values (v_to, b.id, 'managed_rental', v_at);
  end if;
  update vehicles set status = 'available' where id = v_old.id and status = 'on_rent'
     and not exists (select 1 from bookings x where x.vehicle_id = v_old.id and x.id <> b.id and x.status = 'on_rent');
  update vehicles set status = 'on_rent' where id = v_to and status = 'available';
  update field_jobs set vehicle_id = v_to where booking_id = b.id and status in ('scheduled', 'acknowledged') and vehicle_id = v_old.id;
  update vehicle_calendar_blocks set vehicle_id = v_to where booking_id = b.id and removed_at is null and vehicle_id = v_old.id;
  perform app.compute_booking_split(b.id);
  perform app.booking_drafts_rebuild(b.id);
  v_changed := v_changed || format('car driven: %s until %s, then %s', app.vehicle_name(v_old.id), app.fmt_at(v_at), app.vehicle_name(v_to));
  return v_changed || app.insurer_car_offer_clash(p_by, b.id, v_at);
end $$;
revoke all on function app.insurer_car_changed_on(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_car_changed_on(uuid, uuid, jsonb) to service_role;

-- ================================================================ 3. one door: a day given is a change on that day, no day is the car since pickup
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7397: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- no day, on a rental that already changed cars: the last change recorded on a day is taken back by choosing the car the
-- renter had before it. Every other change stays, and so do the booking's owner and split (they are its first car's).
create function app.insurer_car_change_undo(p_by uuid, p_booking uuid, p_to uuid, p_bypass text) returns text[]
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s booking_vehicle_swaps;
  v_blocker text;
begin
  select * into b from bookings where id = p_booking for update;
  if p_to = b.vehicle_id then raise exception 'That is the car the rental already has' using errcode = '23514'; end if;
  select * into s from booking_vehicle_swaps where booking_id = b.id and swapped_at > b.pickup_at order by swapped_at desc, id desc limit 1;
  if not s.dated or s.from_vehicle_id <> p_to or s.to_vehicle_id <> b.vehicle_id then
    raise exception 'The renter already changed cars on this rental: give the day they got the %', app.vehicle_name(p_to) using errcode = '23514';
  end if;
  if nullif(p_bypass, '') is not null and p_bypass::boolean is distinct from app.insurer_bypass(b) then
    raise exception 'Take the car change back first, then change the calendar setting' using errcode = '23514';
  end if;
  if exists (select 1 from owner_statement_lines l join owner_statements st on st.id = l.owner_statement_id
              where l.booking_id = b.id and l.vehicle_id = b.vehicle_id and l.line_type = 'rental' and st.status not in ('void', 'draft')
              having sum(coalesce(l.earned_days, 0)) > (select coalesce(sum(g.days) filter (where not g.is_last), 0) from app.booking_segments(b.id) g where g.vehicle_id = b.vehicle_id)) then
    raise exception 'The owner of the % was already credited for these days on an approved statement: an Admin corrects that statement first', app.vehicle_name(b.vehicle_id) using errcode = '23514';
  end if;
  if b.blocks_calendar then
    v_blocker := app.car_held_by(p_to, b.id, s.swapped_at, b.return_at);
    if v_blocker is not null then
      raise exception 'The % is taken on these dates (%): move that first', app.vehicle_name(p_to), v_blocker using errcode = '23P01';
    end if;
  end if;
  delete from booking_vehicle_swaps where id = s.id;   -- the audit log keeps the row
  perform set_config('app.car_change', b.id::text, true);
  update bookings set vehicle_id = p_to, car_since = (select max(q.swapped_at) from booking_vehicle_swaps q where q.booking_id = b.id and q.swapped_at > b.pickup_at) where id = b.id;
  perform set_config('app.car_change', '', true);
  if b.status::text = 'on_rent' then
    update vehicles set status = 'available' where id = b.vehicle_id and status = 'on_rent'
       and not exists (select 1 from bookings x where x.vehicle_id = b.vehicle_id and x.id <> b.id and x.status = 'on_rent');
    update vehicles set status = 'on_rent' where id = p_to and status = 'available';
  end if;
  update tracker_access_blocks set vehicle_id = p_to where booking_id = b.id and vehicle_id = b.vehicle_id and ends_at is null;
  update field_jobs set vehicle_id = p_to where booking_id = b.id and status in ('scheduled', 'acknowledged') and vehicle_id = b.vehicle_id;
  update vehicle_calendar_blocks set vehicle_id = p_to where booking_id = b.id and removed_at is null and vehicle_id = b.vehicle_id;
  perform app.compute_booking_split(b.id);
  perform app.booking_drafts_rebuild(b.id);
  return array[format('car change of %s taken back: %s', app.fmt_at(s.swapped_at), app.vehicle_name(p_to))] || app.insurer_car_offer_clash(p_by, b.id, s.swapped_at);
end $$;
revoke all on function app.insurer_car_change_undo(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function app.insurer_car_change_undo(uuid, uuid, uuid, text) to service_role;
select pg_temp.patch_fn('app.insurer_car_driven_set(uuid, uuid, jsonb)'::regprocedure,
$o$  if v_to = b.vehicle_id then raise exception 'That is the car the rental already has' using errcode = '23514'; end if;
$o$,
$n$  if exists (select 1 from booking_vehicle_swaps s where s.booking_id = b.id and s.swapped_at > b.pickup_at) then
    return app.insurer_car_change_undo(p_by, b.id, v_to, p ->> 'bypass');
  end if;
  if v_to = b.vehicle_id then raise exception 'That is the car the rental already has' using errcode = '23514'; end if;
$n$);
select pg_temp.patch_fn('app.insurer_car_driven_set(uuid, uuid, jsonb)'::regprocedure,
$o$  update bookings set vehicle_id = v_new.id, owner_id$o$,
$n$  if b.status::text = 'on_rent' and v_new.id <> v_old.id and not v_old.outside_fleet then
    update vehicles set status = 'available' where id = v_old.id and status = 'on_rent'
       and not exists (select 1 from bookings x where x.vehicle_id = v_old.id and x.id <> b.id and x.status = 'on_rent');
    update vehicles set status = 'on_rent' where id = v_new.id and status = 'available';
    update tracker_access_blocks set vehicle_id = v_new.id where booking_id = b.id and vehicle_id = v_old.id and ends_at is null;
  end if;
  update bookings set vehicle_id = v_new.id, car_since = null, owner_id$n$);
-- the offer clash To do is the shared function above
do $$
declare d text := pg_get_functiondef('app.insurer_car_driven_set(uuid, uuid, jsonb)'::regprocedure);
        a integer := position('  -- an offer out for the car on these dates' in d);
        z integer := position(E'  return v_changed;\nend' in d);
begin
  if a = 0 or z < a then raise exception '7397: the offer clash part of insurer_car_driven_set was not found'; end if;
  execute left(d, a - 1) || E'  return v_changed || app.insurer_car_offer_clash(p_by, b.id, b.pickup_at);\nend' || substr(d, z + length(E'  return v_changed;\nend'));
end $$;

select pg_temp.patch_fn('app.insurer_rental_update_pre7262(uuid, jsonb)'::regprocedure,
$o$    v_car := app.insurer_car_driven_set(p_by, b.id, q);
$o$,
$n$    v_car := case when nullif(btrim(coalesce(q ->> 'driven_from', '')), '') is not null then app.insurer_car_changed_on(p_by, b.id, q)
                  else app.insurer_car_driven_set(p_by, b.id, q) end;
  elsif nullif(btrim(coalesce(q ->> 'driven_from', '')), '') is not null then
    raise exception 'driven_from goes with vehicle_id: the car the renter moved to that day' using errcode = '22023';
$n$);
select pg_temp.patch_fn('app.insurer_rental_update_pre7262(uuid, jsonb)'::regprocedure,
$o$v_rest := q - 'vehicle_id' - $o$, $n$v_rest := q - 'vehicle_id' - 'driven_from' - 'driven_reason' - $n$);

-- on or off the calendar, given with a day, is the earlier step's to apply
select pg_temp.patch_fn('app.insurer_rental_update_pre7262(uuid, jsonb)'::regprocedure,
$o$v_rest := v_rest - 'bypass' - 'reason';$o$,
$n$v_rest := v_rest - 'reason'; if nullif(btrim(coalesce(q ->> 'driven_from', '')), '') is null then v_rest := v_rest - 'bypass'; end if;$n$);

-- ================================================================ 4. the rental page and the connector show each car with its days
select pg_temp.patch_fn('app.insurer_rental_json_pre7262(uuid, jsonb)'::regprocedure,
$o$  if x ? 'rates' then$o$,
$n$  x := x || jsonb_build_object('cars_driven', (select coalesce(jsonb_agg(jsonb_build_object('vehicle_id', s.vehicle_id, 'car', app.vehicle_name(s.vehicle_id),
         'from', s.starts_at, 'to', s.ends_at, 'days', s.days) order by s.seq), '[]'::jsonb) from app.booking_segments(b.id) s));
  if x ? 'rates' then$n$);


-- ================================================================ 5. a car handed over part way is asked for from now on
-- What is behind is history: the double-booking rule above still refuses a true overlap. Time between trips and old
-- calendar blocks are not asked again for a car that is already with the renter.
create function app.car_asked_from(b bookings, p_pickup timestamptz, p_return timestamptz) returns timestamptz
language sql stable set search_path = public, app, pg_temp as $$
  select case when b.car_since is null then p_pickup else greatest(p_pickup, b.car_since, least(now(), p_return - interval '1 minute')) end $$;
revoke all on function app.car_asked_from(bookings, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function app.car_asked_from(bookings, timestamptz, timestamptz) to service_role;
select pg_temp.patch_fn('app.calendar_preview_change(uuid, jsonb, timestamptz)'::regprocedure,
$o$app.vehicle_is_available(v_vehicle, v_pickup, v_return, p_booking)$o$,
$n$app.vehicle_is_available(v_vehicle, case when v_vehicle = b.vehicle_id then app.car_asked_from(b, v_pickup, v_return) else v_pickup end, v_return, p_booking)$n$);
-- the change itself was checked by the functions above (app.car_held_by)
select pg_temp.patch_fn('app.booking_before_write()'::regprocedure,
$o$     and not app.vehicle_free_locked(new.vehicle_id, new.pickup_at, new.return_at, new.id) then$o$,
$n$     and not (new.car_since is distinct from old.car_since and coalesce(current_setting('app.car_change', true), '') = new.id::text)
     and not app.vehicle_free_locked(new.vehicle_id, app.car_asked_from(new, new.pickup_at, new.return_at), new.return_at, new.id) then$n$);
-- the other side of it: a rental of the same car that ended before the change is not held up by this one
select pg_temp.patch_fn(f, a || '.pickup_at - v_turn < p_to', 'greatest(' || a || '.pickup_at, ' || a || '.car_since) - v_turn < p_to')
  from (values ('app.vehicle_is_available_pre3810(uuid, timestamptz, timestamptz, uuid)'::regprocedure, 'b'),
               ('app.vehicle_is_available_pre7366(uuid, timestamptz, timestamptz, uuid)'::regprocedure, 'b'),
               ('app.vehicle_blocker_pre7366(uuid, timestamptz, timestamptz, uuid)'::regprocedure, 'x')) x(f, a);
-- the other readers of a rental's hold on its current car
select pg_temp.patch_fn(f, o, n) from (values
  ('app.booking_blockers(uuid)'::regprocedure, 'x.pickup_at - t.turn < b.return_at', 'greatest(x.pickup_at, x.car_since) - t.turn < b.return_at'),
  ('app.booking_blockers(uuid)'::regprocedure, 'else t.turn end > b.pickup_at', 'else t.turn end > greatest(b.pickup_at, b.car_since)'),
  ('app.booking_date_conflicts_pre3810(uuid)'::regprocedure, 'and o.pickup_at < b.return_at', 'and greatest(o.pickup_at, o.car_since) < b.return_at'),
  ('app.booking_date_conflicts_pre3810(uuid)'::regprocedure, 'coalesce(o.checked_in_at, o.return_at) > b.pickup_at', 'coalesce(o.checked_in_at, o.return_at) > greatest(b.pickup_at, b.car_since)'),
  ('app.vehicle_free_until(uuid, timestamptz, uuid)'::regprocedure, 'select b.pickup_at - t.buf as free_until', 'select greatest(b.pickup_at, b.car_since) - t.buf as free_until'),
  ('app.manual_rental_live_clashes(uuid, timestamptz, timestamptz, timestamptz)'::regprocedure, '''overlaps'', b.pickup_at < p_to', '''overlaps'', greatest(b.pickup_at, b.car_since) < p_to'),
  ('app.manual_rental_live_clashes(uuid, timestamptz, timestamptz, timestamptz)'::regprocedure, 'and b.pickup_at - case', 'and greatest(b.pickup_at, b.car_since) - case'),
  ('app.manual_rental_create_0046(uuid, jsonb)'::regprocedure, 'booking_is_placeholder(x.id) and x.pickup_at < v_to', 'booking_is_placeholder(x.id) and greatest(x.pickup_at, x.car_since) < v_to'),
  ('app.manual_rental_create_0058(uuid, jsonb)'::regprocedure, 'booking_is_placeholder(x.id) and x.pickup_at < v_to', 'booking_is_placeholder(x.id) and greatest(x.pickup_at, x.car_since) < v_to')) y(f, o, n);
-- Swap car (now): the replacement is held from the swap
select pg_temp.patch_fn('app.swap_vehicle(uuid, uuid, uuid, text, uuid, uuid, timestamptz)'::regprocedure,
$o$update bookings set vehicle_id = p_to_vehicle where id$o$, $n$update bookings set vehicle_id = p_to_vehicle, car_since = greatest(p_now, pickup_at) where id$n$);
-- a new booking has its car since pickup, and a car changed any other way does not keep the old car's day
create function app.booking_car_since() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'INSERT' then new.car_since := null;
  elsif new.vehicle_id is distinct from old.vehicle_id and new.car_since is not distinct from old.car_since then new.car_since := null;
  end if;
  return new;
end $$;
revoke all on function app.booking_car_since() from public, anon, authenticated;
grant execute on function app.booking_car_since() to service_role;
create trigger a0_car_since before insert or update of vehicle_id on bookings for each row execute function app.booking_car_since();
-- only the functions above write it
create trigger bookings_guard_car_since before update on bookings for each row execute function app.guard_admin_columns('car_since');
