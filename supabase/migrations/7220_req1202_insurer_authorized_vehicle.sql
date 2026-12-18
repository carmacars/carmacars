-- 7220 (REQ-1202, Abbas Dec 16 2026): an insurance replacement keeps what the insurer authorized apart from the car the
-- renter drives. CC-10858: the renter drives a 2023 Mitsubishi Outlander of the fleet, the insurer authorized a 2023 Audi
-- Q7. Staff could only make the paperwork say Q7 by moving the rental to a typed-in "Audi Q7" (a car not in the fleet), so
-- the rental left the Outlander, its calendar and its owner's statement, and the owner was not paid.
--   * bookings.insurer_authorized_vehicle (text, for example "2023 Audi Q7 or similar") and insurer_authorized_class (a
--     car class): what the insurer authorized. Every insurer paperwork prints it in place of the car driven: the invoice
--     and estimate PDF (Vehicle) and the insurer emails (vehicle_name). The renter's agreement keeps the car driven.
--   * The rate sheet follows the authorized class when it is given (app.booking_insurer_rate_trg), else the car's class.
--   * Each authorization line keeps the vehicle and class authorized with it (insurer_authorizations.vehicle, class_code).
--   * The car driven: insurer_rental_update takes vehicle_id (a car of the fleet). The rental moves to it from pickup: the
--     car's owner, split terms and management follow (as a confirmed booking moved to another car, 0025), open jobs follow,
--     and a rental that was on a car typed in goes on the calendar and counts for the owner (2480 rule: an insurer rental
--     off the calendar is not the owner's revenue), unless bypass is given. A typed-in car that was standing in for the
--     authorized one becomes the authorized vehicle when none is set. A confirmed or on-rent booking holding the car
--     refuses the move; an offer out on those dates stays and gets a customer service To do (withdrawing it is a person's choice).
-- No applied migration is edited: functions are wrapped (_pre7220) or replaced from their live definition.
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

-- ================================================================ 1. the columns
alter table bookings add column if not exists insurer_authorized_vehicle text
  check (insurer_authorized_vehicle is null or char_length(insurer_authorized_vehicle) between 1 and 120);
alter table bookings add column if not exists insurer_authorized_class text references vehicle_classes (code);
create index if not exists bookings_insurer_authorized_class_idx on bookings (insurer_authorized_class) where insurer_authorized_class is not null;
comment on column bookings.insurer_authorized_vehicle is 'REQ-1202 (7220): the car the insurer authorized (for example "2023 Audi Q7 or similar"). Insurer paperwork prints it in place of the car driven (vehicle_id), which keeps the owner, the calendar and the statement. Null: the car driven.';
comment on column bookings.insurer_authorized_class is 'REQ-1202 (7220): the car class the insurer authorized; its rate sheet row is the one used. Null: the class of the car driven.';

alter table insurer_authorizations add column if not exists vehicle text check (vehicle is null or char_length(vehicle) between 1 and 120);
alter table insurer_authorizations add column if not exists class_code text references vehicle_classes (code);
create index if not exists insurer_authorizations_class_idx on insurer_authorizations (class_code) where class_code is not null;
comment on column insurer_authorizations.vehicle is 'REQ-1202: the vehicle authorized with this line (the booking''s insurer_authorized_vehicle then).';

-- the name the insurer reads: the authorized vehicle, else the authorized class, else the car driven
create function app.insurer_vehicle_name(b bookings) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(b.insurer_authorized_vehicle,
                  (select vc.label || ' class' from vehicle_classes vc where vc.code = b.insurer_authorized_class),
                  app.vehicle_name(b.vehicle_id))
$$;
revoke all on function app.insurer_vehicle_name(bookings) from public, anon, authenticated;
grant execute on function app.insurer_vehicle_name(bookings) to service_role;

-- ================================================================ 2. the rate sheet follows the authorized class
create or replace function app.booking_insurer_rate_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r insurer_rates;
  v_reason text := nullif(btrim(coalesce(current_setting('app.insurer_rate_reason', true), '')), '');
  v_rate_changed boolean;
  v_context_changed boolean;
begin
  if new.bill_to = 'renter' or new.insurer_id is null or new.booking_type = 'owner' then
    new.insurer_rate_id := null; new.insurer_sheet_daily_rate_cents := null;
    if new.insurer_id is null then new.insurer_rate_reason := null; end if;
    return new;
  end if;
  -- REQ-1202: the class the insurer authorized, else the classes of the car driven
  r := case when new.insurer_authorized_class is not null then app.insurer_rate_at(new.insurer_id, new.insurer_authorized_class, app.local_date(new.pickup_at))
            else app.insurer_rate_for(new.insurer_id, new.vehicle_id, app.local_date(new.pickup_at)) end;
  if r.daily_rate_cents is null then r := null; end if;
  v_rate_changed := tg_op = 'INSERT' or new.insurer_authorized_daily_rate_cents is distinct from old.insurer_authorized_daily_rate_cents;
  v_context_changed := tg_op = 'UPDATE' and (new.insurer_id is distinct from old.insurer_id or new.vehicle_id is distinct from old.vehicle_id
                         or new.insurer_authorized_class is distinct from old.insurer_authorized_class
                         or new.bill_to is distinct from old.bill_to or app.local_date(new.pickup_at) is distinct from app.local_date(old.pickup_at));
  if r.id is null then
    new.insurer_rate_id := null; new.insurer_sheet_daily_rate_cents := null;
    if v_rate_changed and v_reason is not null then new.insurer_rate_reason := v_reason; end if;
    return new;
  end if;
  new.insurer_rate_id := r.id;
  new.insurer_sheet_daily_rate_cents := r.daily_rate_cents;
  if new.insurer_authorized_daily_rate_cents is null then
    new.insurer_authorized_daily_rate_cents := r.daily_rate_cents;
    new.insurer_rate_reason := null;
  elsif v_rate_changed then
    if new.insurer_authorized_daily_rate_cents = r.daily_rate_cents then
      new.insurer_rate_reason := null;
    elsif v_reason is not null then
      new.insurer_rate_reason := v_reason;
    elsif tg_op = 'UPDATE' then
      raise exception 'The daily rate authorized (%) differs from % rate sheet for % (%): give the reason for the different rate, or leave it empty to take the sheet''s',
        app.fmt_money(new.insurer_authorized_daily_rate_cents), (select i.name || '''s' from insurers i where i.id = new.insurer_id),
        (select vc.label from vehicle_classes vc where vc.code = r.class_code), app.fmt_money(r.daily_rate_cents)
        using errcode = '22023';
    end if;
  elsif v_context_changed and old.insurer_rate_reason is null
        and (old.insurer_sheet_daily_rate_cents is null or old.insurer_authorized_daily_rate_cents is not distinct from old.insurer_sheet_daily_rate_cents)
        and (old.insurer_sheet_daily_rate_cents is not null or old.insurer_id is distinct from new.insurer_id or old.bill_to = 'renter') then
    new.insurer_authorized_daily_rate_cents := r.daily_rate_cents;
  end if;
  return new;
end $$;

-- ================================================================ 3. each authorization line keeps the vehicle
create or replace function app.insurer_auth_record(p_by uuid, p_booking uuid, p_kind text, p jsonb) returns insurer_authorizations
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_on date;
  v_ref text := nullif(btrim(coalesce(p ->> 'authorization_reference', '')), '');
  v_note text := nullif(btrim(coalesce(p ->> 'authorization_note', '')), '');
  a insurer_authorizations;
begin
  select * into b from bookings where id = p_booking;
  begin v_on := coalesce(nullif(btrim(coalesce(p ->> 'authorized_on', '')), '')::date, app.local_date(now()));
  exception when others then raise exception 'authorized_on: the day the insurer authorized it (yyyy-mm-dd)' using errcode = '22023'; end;
  if v_on > app.local_date(now()) then raise exception 'authorized_on: the day it was authorized cannot be in the future' using errcode = '22023'; end if;
  if char_length(coalesce(v_ref, '')) > 120 then raise exception 'authorization_reference: at most 120 characters' using errcode = '22023'; end if;
  insert into insurer_authorizations (booking_id, kind, daily_rate_cents, days, return_at, authorized_on, reference, note, created_by, vehicle, class_code)
  values (b.id, p_kind, b.insurer_authorized_daily_rate_cents, b.insurer_authorized_days, b.return_at, v_on, v_ref, left(v_note, 500), p_by,
          b.insurer_authorized_vehicle, b.insurer_authorized_class)
  returning * into a;
  perform app.insurer_log(p_by, b.id, format('Authorization (%s): %s a day, %s%s, authorized %s%s',
    case p_kind when 'initial' then 'first' when 'extension' then 'extension' else 'change' end,
    coalesce(app.fmt_money(a.daily_rate_cents), 'no rate'), coalesce(a.days || ' day(s)', 'days not given'),
    coalesce(', ' || app.insurer_vehicle_name(b), ''), to_char(v_on, 'Mon DD, YYYY'), coalesce(', reference ' || v_ref, '')));
  return a;
end $$;

-- ================================================================ 4. setting the authorized vehicle (one place)
-- p: authorized_vehicle (text; empty clears it), authorized_class (a class code; empty clears it). Returns what changed.
create function app.insurer_authorized_vehicle_set(p_booking uuid, p jsonb) returns text[]
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_veh text;
  v_class text;
  v_changed text[] := '{}';
begin
  select * into b from bookings where id = p_booking for update;
  if p ? 'authorized_vehicle' then
    v_veh := nullif(btrim(regexp_replace(coalesce(p ->> 'authorized_vehicle', ''), '\s+', ' ', 'g')), '');
    if char_length(coalesce(v_veh, '')) > 120 then raise exception 'authorized_vehicle: at most 120 characters' using errcode = '22023'; end if;
    if v_veh is distinct from b.insurer_authorized_vehicle then
      update bookings set insurer_authorized_vehicle = v_veh where id = b.id;
      v_changed := v_changed || 'vehicle authorized'::text;
    end if;
  end if;
  if p ? 'authorized_class' then
    v_class := nullif(btrim(coalesce(p ->> 'authorized_class', '')), '');
    if v_class is not null and not exists (select 1 from vehicle_classes where code = v_class) then
      raise exception 'authorized_class: one of %', (select string_agg(code, ', ' order by sort_order) from vehicle_classes where is_active) using errcode = '22023';
    end if;
    if v_class is distinct from b.insurer_authorized_class then
      update bookings set insurer_authorized_class = v_class where id = b.id;
      v_changed := v_changed || 'class authorized'::text;
    end if;
  end if;
  return v_changed;
end $$;
revoke all on function app.insurer_authorized_vehicle_set(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_authorized_vehicle_set(uuid, jsonb) to service_role;

-- ================================================================ 5. the car driven (a car of the fleet)
-- p: vehicle_id, bypass (optional), reason (optional). The rental is already out: this records which car the renter has
-- had since pickup (a correction, not a swap during the rental: Swap vehicle stays for that).
create function app.insurer_car_driven_set(p_by uuid, p_booking uuid, p jsonb) returns text[]
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_old vehicles;
  v_new vehicles;
  v_to uuid;
  v_bypass boolean;
  v_blocker text;
  v_offers text;
  v_changed text[] := '{}';
begin
  begin v_to := nullif(btrim(coalesce(p ->> 'vehicle_id', '')), '')::uuid;
  exception when others then raise exception 'vehicle_id: a car of the fleet (its id)' using errcode = '22023'; end;
  if v_to is null then raise exception 'vehicle_id: choose the car the renter drives' using errcode = '22023'; end if;
  perform 1 from vehicles where id in ((select vehicle_id from bookings where id = p_booking), v_to) order by id for no key update;
  select * into b from bookings where id = p_booking for update;
  -- not once returned: the rental may already be on the first owner's statement or payout (a returned rental is fixed
  -- by an Admin with the statement in view)
  if b.status::text not in ('confirmed', 'on_rent') then
    raise exception 'Booking % is %: the car driven changes on a confirmed or on-rent rental', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  if v_to = b.vehicle_id then raise exception 'That is the car the rental already has' using errcode = '23514'; end if;
  select * into v_old from vehicles where id = b.vehicle_id;
  select * into v_new from vehicles where id = v_to;
  if v_new.id is null or v_new.outside_fleet or v_new.retired_at is not null or coalesce(v_new.is_sample, false) then
    raise exception 'vehicle_id: not a car of the fleet (a car typed in is changed with car {year, make, model, plate})' using errcode = 'P0002';
  end if;
  v_bypass := case when p ? 'bypass' and nullif(p ->> 'bypass', '') is not null then (p ->> 'bypass')::boolean
                   when v_old.outside_fleet then false else app.insurer_bypass(b) end;
  -- a booking that holds the car on these dates refuses it (the renter cannot drive a car another renter has)
  if not app.vehicle_is_available(v_to, b.pickup_at, b.return_at, b.id) then
    v_blocker := coalesce(app.vehicle_blocker(v_to, b.pickup_at, b.return_at, b.id), 'a booking or a calendar block');
    if not v_bypass then
      raise exception 'The % is taken on these dates (%): move that booking first, or keep this rental off the calendar', app.vehicle_name(v_to), v_blocker using errcode = '23P01';
    end if;
  end if;
  -- the typed-in car stood for the authorized one (CC-10858): it becomes the authorized vehicle when none is set
  if v_old.outside_fleet and b.insurer_authorized_vehicle is null then
    update bookings set insurer_authorized_vehicle = left(app.vehicle_name(v_old.id), 120) where id = b.id;
    v_changed := v_changed || 'vehicle authorized'::text;
  end if;
  -- the owner, management and split of the car driven (as 0025 does for a confirmed booking moved before pickup)
  perform set_config('app.car_change', b.id::text, true);
  update bookings set vehicle_id = v_new.id, owner_id = v_new.owner_id, management_mode = v_new.management_mode,
         is_shareholder_vehicle = v_new.is_shareholder_owned,
         company_share_bps = (app.vehicle_split_terms(v_new.id, app.local_date(coalesce(booked_at, now())), booking_type::text)).company_share_bps
   where id = b.id;
  perform set_config('app.car_change', '', true);
  insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, reason, approved_by)
  values (b.id, v_old.id, v_new.id, coalesce(nullif(btrim(p ->> 'reason'), ''), 'Insurance replacement: the car the renter drives'), p_by);
  update field_jobs set vehicle_id = v_new.id where booking_id = b.id and status in ('scheduled', 'acknowledged') and vehicle_id = v_old.id;
  update vehicle_calendar_blocks set vehicle_id = v_new.id where booking_id = b.id and removed_at is null and vehicle_id = v_old.id;
  v_changed := v_changed || format('car driven: %s', app.vehicle_name(v_new.id));
  if v_bypass is distinct from app.insurer_bypass(b) then
    perform app.set_blocks_calendar(b.id, not v_bypass, p_by,
      case when v_bypass then 'Insurance replacement: off the calendar and owner notices' else 'Insurance replacement: on the car driven, shown to the owner' end);
    v_changed := v_changed || case when v_bypass then 'off the calendar and owner notices' else 'on the calendar, shown to the owner' end;
  end if;
  perform app.compute_booking_split(b.id);
  -- an offer out for the car on these dates: a person decides (withdraw it, move it, or change this rental)
  select string_agg(x.booking_number, ', ' order by x.pickup_at) into v_offers from bookings x
   where x.vehicle_id = v_to and x.id <> b.id and x.status in ('offered', 'requested', 'tentative') and x.pickup_at < b.return_at and x.return_at > b.pickup_at;
  if v_offers is not null and not v_bypass then
    perform app.raise_task(p_type => 'calendar_offer_clash',
      p_title => format('%s overlaps insurance replacement %s on the %s', v_offers, b.booking_number, app.vehicle_name(v_to)),
      p_detail => format('The renter of %s drives the %s until %s. Withdraw or move %s, or give it another car.', b.booking_number, app.vehicle_name(v_to),
                         to_char(b.return_at at time zone 'America/Toronto', 'Mon DD, YYYY HH12:MI AM'), v_offers),
      p_booking => b.id, p_vehicle => v_to, p_dedupe => 'insurer_car_driven_offer:' || b.id || ':' || v_to, p_created_by => p_by);
    v_changed := v_changed || format('overlaps %s (a customer service To do)', v_offers);
  end if;
  return v_changed;
end $$;
revoke all on function app.insurer_car_driven_set(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_car_driven_set(uuid, uuid, jsonb) to service_role;

-- ================================================================ 6. writing: Add and the claim
alter function app.insurer_rental_create(uuid, jsonb) rename to insurer_rental_create_pre7220;
create function app.insurer_rental_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb);
  v jsonb;
  v_r0 bigint;
begin
  v := app.insurer_rental_create_pre7220(p_by, q - 'authorized_vehicle' - 'authorized_class');
  if nullif(v ->> 'booking_id', '') is not null and (q ? 'authorized_vehicle' or q ? 'authorized_class') then
    select insurer_authorized_daily_rate_cents into v_r0 from bookings where id = (v ->> 'booking_id')::uuid;
    perform app.insurer_authorized_vehicle_set((v ->> 'booking_id')::uuid, q);
    update insurer_authorizations a set vehicle = b.insurer_authorized_vehicle, class_code = b.insurer_authorized_class
      from bookings b where b.id = (v ->> 'booking_id')::uuid and a.booking_id = b.id and a.vehicle is null and a.class_code is null
       and (b.insurer_authorized_vehicle is not null or b.insurer_authorized_class is not null)
       and a.created_at >= now();
    -- the class's sheet rate replaced the rate given: one more line with it, and the invoice follows
    if (select insurer_authorized_daily_rate_cents from bookings where id = (v ->> 'booking_id')::uuid) is distinct from v_r0 then
      perform app.insurer_auth_record(p_by, (v ->> 'booking_id')::uuid, 'change', q - 'authorized_daily_rate_cents');
      if exists (select 1 from insurer_invoices where booking_id = (v ->> 'booking_id')::uuid) then perform app.draft_insurer_invoice((v ->> 'booking_id')::uuid, p_by); end if;
    end if;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_rental_create(uuid, jsonb)'::regprocedure, 'app.insurer_rental_create_pre7220(uuid, jsonb)'::regprocedure);

-- the first line is written inside Add (6568) before the vehicle is set: the frozen-line trigger lets this one fill in
-- the vehicle in the same transaction, never later
create or replace function app.insurer_authorizations_frozen() returns trigger language plpgsql set search_path = public, app, pg_temp as $$
begin
  if old.created_at >= now() and old.vehicle is null and old.class_code is null
     and (to_jsonb(new) - 'created_by' - 'total_cents' - 'vehicle' - 'class_code') is not distinct from (to_jsonb(old) - 'created_by' - 'total_cents' - 'vehicle' - 'class_code')
     and new.created_by is not distinct from old.created_by then
    return new;
  end if;
  if (to_jsonb(new) - 'created_by' - 'total_cents') is distinct from (to_jsonb(old) - 'created_by' - 'total_cents') or new.created_by is not null then
    raise exception 'An authorization line is never changed: record a new one' using errcode = '23514';
  end if;
  return new;
end $$;

-- The claim: p as before, plus authorized_vehicle and authorized_class (what the insurer authorized; a change adds an
-- authorization line) and vehicle_id (the car of the fleet the renter drives), with bypass.
alter function app.insurer_rental_update(uuid, jsonb) rename to insurer_rental_update_pre7220;
create function app.insurer_rental_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb);
  b bookings;
  v jsonb;
  v_car text[] := '{}';
  v_auth text[] := '{}';
  v_rest jsonb;
  v_r1 bigint;
begin
  perform app.insurer_assert(p_by);
  b := app.insurer_booking(q ->> 'booking');
  -- the rate reason (0183) also covers a class change below, which re-reads the rate sheet
  if nullif(btrim(coalesce(q ->> 'reason', '')), '') is not null then perform set_config('app.insurer_rate_reason', btrim(q ->> 'reason'), true); end if;
  if nullif(q ->> 'vehicle_id', '') is not null then
    -- the car driven decides whose payout this is: Finance, customer service or an Admin (7110)
    perform app.insurer_invoices_assert(p_by);
    v_car := app.insurer_car_driven_set(p_by, b.id, q);
  end if;
  if q ? 'authorized_vehicle' or q ? 'authorized_class' then
    v_auth := app.insurer_authorized_vehicle_set(b.id, q);
  end if;
  select insurer_authorized_daily_rate_cents into v_r1 from bookings where id = b.id;
  -- what is left for the earlier steps (bypass and the swap reason went with the car driven)
  v_rest := q - 'vehicle_id' - 'authorized_vehicle' - 'authorized_class';
  if nullif(q ->> 'vehicle_id', '') is not null then v_rest := v_rest - 'bypass' - 'reason'; end if;
  if cardinality(v_auth) > 0 and not (v_rest ? 'record_authorization') then v_rest := v_rest || jsonb_build_object('record_authorization', true); end if;
  if (select count(*) from jsonb_object_keys(v_rest)) > 1 then
    v := app.insurer_rental_update_pre7220(p_by, v_rest);
  else
    v := jsonb_build_object('booking_number', b.booking_number, 'changed', '[]'::jsonb);
  end if;
  -- a class change moved the rate to the class's sheet (the 6568 step saw it already moved): the invoice follows
  if v_r1 is distinct from b.insurer_authorized_daily_rate_cents and exists (select 1 from insurer_invoices where booking_id = b.id) then
    perform app.draft_insurer_invoice(b.id, p_by);
  end if;
  if cardinality(v_car) + cardinality(v_auth) > 0 then
    perform app.insurer_log(p_by, b.id, 'Changed: ' || array_to_string(v_car || v_auth, ', '));
    v := jsonb_set(v, '{changed}', coalesce(v -> 'changed', '[]'::jsonb) || to_jsonb(v_car || v_auth));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_rental_update(uuid, jsonb)'::regprocedure, 'app.insurer_rental_update_pre7220(uuid, jsonb)'::regprocedure);

-- ================================================================ 7. reading
alter function app.insurer_rental_json(uuid, jsonb) rename to insurer_rental_json_pre7220;
create function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_rental_json_pre7220(p_user, p);
  b bookings;
begin
  select * into b from bookings where id = (x #>> '{booking,id}')::uuid;
  x := jsonb_set(x, '{booking}', (x -> 'booking') || jsonb_build_object('authorized_vehicle', b.insurer_authorized_vehicle, 'authorized_class', b.insurer_authorized_class,
         'authorized_class_label', (select vc.label from vehicle_classes vc where vc.code = b.insurer_authorized_class),
         'insurer_vehicle', app.insurer_vehicle_name(b), 'counts_for_owner', app.booking_counts_for_owner(b)));
  x := x || jsonb_build_object('classes', (select coalesce(jsonb_agg(jsonb_build_object('code', vc.code, 'label', vc.label) order by vc.sort_order), '[]'::jsonb) from vehicle_classes vc where vc.is_active));
  if x ? 'rates' then
    x := jsonb_set(x, '{rates,authorized}', (x #> '{rates,authorized}') || jsonb_build_object('vehicle', b.insurer_authorized_vehicle, 'class_code', b.insurer_authorized_class));
    x := jsonb_set(x, '{rates,history}', coalesce((select jsonb_agg(h || jsonb_build_object('vehicle', a.vehicle, 'class_code', a.class_code) order by n)
           from jsonb_array_elements(x #> '{rates,history}') with ordinality e(h, n) left join insurer_authorizations a on a.id = (h ->> 'id')::uuid), '[]'::jsonb));
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.insurer_rental_json(uuid, jsonb)'::regprocedure, 'app.insurer_rental_json_pre7220(uuid, jsonb)'::regprocedure);

alter function app.insurer_rentals_json(uuid, jsonb) rename to insurer_rentals_json_pre7220;
create function app.insurer_rentals_json(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.insurer_rentals_json_pre7220(p_user, p);
begin
  return x || jsonb_build_object('rows', (select coalesce(jsonb_agg(e.value || jsonb_build_object('authorized_vehicle', app.insurer_vehicle_name(b)) order by e.ordinality), '[]'::jsonb)
    from jsonb_array_elements(x -> 'rows') with ordinality e left join bookings b on b.booking_number = e.value ->> 'booking_number'));
end $$;
select pg_temp.copy_grants('app.insurer_rentals_json(uuid, jsonb)'::regprocedure, 'app.insurer_rentals_json_pre7220(uuid, jsonb)'::regprocedure);

-- ================================================================ 8. what the insurer reads: the PDF and the emails
alter function app.pdf_facts(text, text, uuid) rename to pdf_facts_pre7220;
create function app.pdf_facts(p_kind text, p_key text, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  f jsonb := app.pdf_facts_pre7220(p_kind, p_key, p_user);
  b bookings;
begin
  -- a sent version (<invoice>:v<n>) prints as it was sent
  if p_kind <> 'insurer_invoice' or f is null or p_key ~ ':v[0-9]+' then return f; end if;
  select bk.* into b from insurer_invoices ii join bookings bk on bk.id = ii.booking_id where ii.id = app.file_key_id(p_key);
  if b.id is null or (b.insurer_authorized_vehicle is null and b.insurer_authorized_class is null) then return f; end if;
  return f || jsonb_build_object('vehicle', app.insurer_vehicle_name(b), 'plate', null);
end $$;
select pg_temp.copy_grants('app.pdf_facts(text, text, uuid)'::regprocedure, 'app.pdf_facts_pre7220(text, text, uuid)'::regprocedure);

alter function app.notification_payload(text, app_events, jsonb) rename to notification_payload_pre7220;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.notification_payload_pre7220(p_code, p_event, p_to);
  b bookings;
begin
  if p_code not in ('insurer_invoice', 'insurer_estimate') then return x; end if;
  select * into b from bookings where id = coalesce((select ii.booking_id from insurer_invoices ii where ii.id = p_event.entity_id),
                                                    case when p_event.entity = 'booking' then p_event.entity_id end);
  if b.id is null or (b.insurer_authorized_vehicle is null and b.insurer_authorized_class is null) then return x; end if;
  return x || jsonb_build_object('vehicle_name', app.insurer_vehicle_name(b));
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.notification_payload_pre7220(text, app_events, jsonb)'::regprocedure);
