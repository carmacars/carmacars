-- 7630 (REQ-1219, Abbas Dec 18 2026: "make sure that km overage automatically does the same as well and same with gas as well"):
-- the hourly job (7296) bills km and fuel only from the booking's own readings, and the To do of 7431 asks staff to enter
-- them, but nothing took them once the car was back: "Add photos and readings on one screen" was refused ("a return is
-- recorded while the car is on rent"), or, on a finished report, kept them on the report and never on the booking; the
-- connector had no tool. So a late reading was never billed.
--   1. app.booking_readings_write: the readings of a pickup or return already recorded, on the booking and its report; the
--      km and fuel charges (only these) are worked out again. A reading already billed is not changed.
--      app.set_assessed_line keeps the rules for every caller: km and fuel charged by hand are not charged again by
--      themselves, and a closed booking gets no new or higher one (2815). app.booking_km_driven is unknown when the car was
--      changed during the rental and a reading of the change is missing (it compared the odometers of two cars).
--      Fuel is not compared between two cars. On a reviewed, billed or old return a new charge is Finance's: the To do says
--      what the readings come to and what is already charged, and km or fuel never add up to more than the readings.
--   2. The one screen, on a pickup or return already recorded, adds the photos and fills the empty readings.
--   3. booking_readings_set: an Admin, Fleet or Finance corrects or adds them, on the photo report and by the connector tool
--      correct_readings.
-- No applied migration is edited. SCHEMA_MARKER 7630.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7630: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 0. the km and fuel rules, for every caller
-- the car was changed while the renter had it (a change before the pickup writes a swap row too)
create function app.car_changed_on_trip(p_booking uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select count(*)::integer from bookings b join booking_vehicle_swaps s on s.booking_id = b.id
   where b.id = p_booking and s.swapped_at > coalesce(b.handed_over_at, b.pickup_at)
     and s.reason not like 'Car changed before pickup:%' and s.reason <> 'Change request before pickup'
$$;

create or replace function app.booking_km_driven(p_booking uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when b.odometer_in_km is null or b.odometer_out_km is null or x.n_out < x.n or x.n_in < x.n then null
              else b.odometer_in_km - b.odometer_out_km + x.km_out - x.km_in end
    from bookings b
    cross join lateral (
      select app.car_changed_on_trip(b.id) as n,
             count(c.odometer_km) filter (where c.kind = 'swap_out') as n_out, count(c.odometer_km) filter (where c.kind = 'swap_in') as n_in,
             coalesce(sum(c.odometer_km) filter (where c.kind = 'swap_out'), 0)::integer as km_out,
             coalesce(sum(c.odometer_km) filter (where c.kind = 'swap_in'), 0)::integer as km_in
        from condition_reports c where c.booking_id = b.id and c.kind in ('swap_out', 'swap_in') and c.completed_at is not null) x
   where b.id = p_booking
$$;

-- one rule for km and for fuel: the charges on a booking never add up to more than its readings come to, unless a person says so
-- with a note that starts with "In addition" (that charge is on top and is counted nowhere here). A pump price Finance enters is the
-- real cost: it may be more than the estimate, until the readings are corrected down
create function app.reading_codes(p_key text) returns text[]
language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_key = 'mileage_overage' then array['mileage_overage'] when p_key in ('fuel', 'recharging', 'fuel_service_fee') then array['fuel', 'recharging', 'fuel_service_fee'] end
$$;
-- p_hand: only the charges a person added by their name (their key is not the automatic one)
create function app.reading_charged(p_booking uuid, p_key text, p_hand boolean default false) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(li.amount_cents), 0)::bigint from booking_line_items li
   where li.booking_id = p_booking and li.voided_at is null and li.charged_to_renter and li.charge_type = any (app.reading_codes(p_key))
     and coalesce(li.supporting_refs ->> 'note', '') !~* '^in addition'
     and (not p_hand or coalesce(li.assessment_key, '') not in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee'))
$$;

-- readings entered on a return older than the days the job bills by itself: a person decides on any new charge
create function app.return_old(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(b.checked_in_at, b.return_at) < now() - make_interval(days => (app.settings()).deposit_auto_max_age_days) from bookings b where b.id = p_booking
$$;
create function app.readings_late(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.return_old(b.id)
     and (exists (select 1 from booking_events e where e.booking_id = b.id and (e.details ->> 'readings' = 'true' or e.details ? 'after_trip'))
       -- photos and readings added later to a pickup or return recorded without them
       or exists (select 1 from condition_reports c where c.booking_id = b.id and c.kind in ('pickup', 'return') and c.recorded_now is not null and c.completed_at is not null))
    from bookings b where b.id = p_booking
$$;

-- fuel is compared on one car: a car changed on the trip has two tanks, so nothing is worked out by itself
select pg_temp.patch_fn('app.fuel_shortfall(uuid)'::regprocedure,
$o$  v_prepaid := app.booking_has_prepaid_fuel(p_booking);$o$,
$n$  if app.car_changed_on_trip(p_booking) > 0 then v_short := null; end if;
  v_prepaid := app.booking_has_prepaid_fuel(p_booking);$n$);
select pg_temp.patch_fn('app.fuel_shortfall(uuid)'::regprocedure,
$o$    'working', case when v_short is null then$o$,
$n$    'working', case when app.car_changed_on_trip(p_booking) > 0 then 'The car was changed on the trip: compare the fuel of each car.' when v_short is null then$n$);

-- what a person decided: added by hand, or an automatic charge an Admin changed or Finance priced from the pump or a receipt
create function app.reading_priced(p_booking uuid, p_key text) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.reading_charged(p_booking, p_key, true) + coalesce(sum(li.amount_cents), 0)::bigint from booking_line_items li
   where li.booking_id = p_booking and li.voided_at is null and li.charged_to_renter and li.assessment_key = any (app.reading_codes(p_key))
     and (li.override_by is not null or coalesce(li.supporting_refs ->> 'receipt_document_id', li.supporting_refs ->> 'pump_cost_cents') is not null)
$$;

create function app.reading_owed(p_booking uuid, p_key text) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_key = 'mileage_overage'
              then public.calc_mileage_overage(0, greatest(coalesce(app.booking_km_driven(b.id), 0), 0), b.km_allowance_total, b.overage_cents_per_km)::bigint
              else coalesce((app.fuel_shortfall(b.id) ->> 'total_cents')::bigint, 0) end
    from bookings b where b.id = p_booking
$$;

-- both readings are in, so what they come to is known
create function app.reading_known(p_booking uuid, p_key text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_key = 'mileage_overage' then app.booking_km_driven(b.id) is not null
              else b.fuel_out_pct is not null and b.fuel_in_pct is not null and app.car_changed_on_trip(b.id) = 0 end
    from bookings b where b.id = p_booking
$$;

-- what the readings come to and is not on the booking (or is there and is too much), in words for the To do; null when nothing is missing
create function app.readings_owed(p_booking uuid) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_changed boolean := app.car_changed_on_trip(p_booking) > 0;
  v_owed bigint;
  v_on bigint;
  v_out text[] := '{}';
  v_key text;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status::text <> 'returned' or b.booking_type::text = 'owner' then return null; end if;
  foreach v_key in array array['mileage_overage', 'fuel'] loop
    -- waived, or a person set the price: that decision stands
    continue when exists (select 1 from check_in_waivers w where w.booking_id = p_booking and w.assessment_key = any (app.reading_codes(v_key)))
      or exists (select 1 from booking_line_items li where li.booking_id = p_booking and li.charge_type = any (app.reading_codes(v_key))
                   and coalesce(li.supporting_refs ->> 'note', '') !~* '^in addition'
                   and ((li.voided_at is not null and li.void_reason like 'Waived by an Admin%')
                     or (li.voided_at is null and (li.override_by is not null or coalesce(li.supporting_refs ->> 'receipt_document_id', li.supporting_refs ->> 'pump_cost_cents') is not null))));
    v_owed := app.reading_owed(p_booking, v_key);
    v_on := app.reading_charged(p_booking, v_key);
    if v_owed > v_on then
      v_out := v_out || format('%s: the readings come to %s, %s is already on the booking, so %s is not charged.',
                               case v_key when 'mileage_overage' then 'Kilometres' else 'Fuel' end, app.fmt_money(v_owed), app.fmt_money(v_on), app.fmt_money(v_owed - v_on));
    elsif v_on > v_owed and app.reading_known(p_booking, v_key) and app.reading_charged(p_booking, v_key, true) > 0 then
      v_out := v_out || format('%s: %s was added by hand and the readings come to only %s. Lower it or waive it; once it is billed, refund the difference and close this.',
                               case v_key when 'mileage_overage' then 'Kilometres' else 'Fuel' end, app.fmt_money(v_on), app.fmt_money(v_owed));
    elsif v_changed and v_on = 0 and v_key = 'mileage_overage' and app.booking_km_driven(p_booking) is null and b.odometer_out_km is not null and b.odometer_in_km is not null then
      v_out := v_out || 'Kilometres: the car was changed on the trip and a reading of the change is missing, so none were charged.'::text;
    elsif v_changed and v_on = 0 and v_key = 'fuel' and b.fuel_in_pct < b.fuel_out_pct and not app.booking_has_prepaid_fuel(p_booking) then
      v_out := v_out || 'Fuel: the car was changed on the trip, so none was charged. Compare the fuel of each car.'::text;
    end if;
  end loop;
  return nullif(array_to_string(v_out, ' '), '');
end $$;

-- the To do for Finance follows the booking: its words change with the charges, and it closes when nothing is missing.
-- p_raise: 'yes', 'once' (not again after a person closed it) or 'no' (only an open one is kept right)
create function app.readings_owed_todo(p_booking uuid, p_raise text) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_owed text := app.readings_owed(p_booking);
  v_text text;
begin
  if v_owed is null then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Nothing is left to charge for the readings.'
     where dedupe_key = 'readings_review:' || p_booking and status in ('open', 'in_progress', 'waiting');
    return false;
  end if;
  select * into b from bookings where id = p_booking;
  v_text := left(concat_ws(' ', v_owed,
    case when exists (select 1 from condition_reports c where c.booking_id = p_booking and c.kind = 'return' and c.reviewed_by is not null) then 'A person already reviewed this return.'
         when app.readings_late(p_booking) then 'The return is old, so nothing new is billed by itself.' end,
    'If the renter owes a part that is not charged, add it (Fees on the booking). When it is right as it is, close this.'), 2000);
  update tasks set detail = v_text where dedupe_key = 'readings_review:' || p_booking and status in ('open', 'in_progress', 'waiting');
  if found then return true; end if;
  if p_raise = 'no' or (p_raise = 'once' and exists (select 1 from tasks where dedupe_key = 'readings_review:' || p_booking and status <> 'cancelled')) then return false; end if;
  perform app.raise_task(p_type => 'recover_charge_review', p_title => left(format('Booking %s: check the km and fuel charge', b.booking_number), 200), p_detail => v_text,
      p_booking => b.id, p_renter => b.renter_id, p_dedupe => 'readings_review:' || b.id);
  return true;
end $$;
create function app.readings_todo_follow() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  -- (a return being undone is on rent again: app.booking_undo_return cancels the To do, so the next return can raise it)
  if exists (select 1 from tasks where dedupe_key = 'readings_review:' || new.booking_id and status in ('open', 'in_progress', 'waiting'))
     and (select status::text from bookings where id = new.booking_id) in ('returned', 'closed') then
    perform app.readings_owed_todo(new.booking_id, 'no');
  end if;
  return null;
end $$;
create trigger readings_todo_follow after insert or update of amount_cents, voided_at, override_by on booking_line_items
  for each row when (new.charge_type in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee')) execute function app.readings_todo_follow();

select pg_temp.patch_fn('app.set_assessed_line(uuid, text, text, numeric, bigint, bigint, text, jsonb, uuid, uuid, uuid)'::regprocedure,
$o$  if coalesce(p_amount_cents, 0) = 0 then$o$,
$n$  -- 7630 (REQ-1219): km and fuel from the readings. By itself: with no person, or while damage is billed (app.bill_damage)
  if p_key in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee') then
    -- a pump price or receipt a person entered is not replaced by the estimate
    if (coalesce(p_amount_cents, 0) > 0 or app.car_changed_on_trip(p_booking) > 0) and (p_by is null or current_setting('app.readings_by_itself', true) = 'on')
       and coalesce(li.supporting_refs ->> 'receipt_document_id', li.supporting_refs ->> 'pump_cost_cents') is not null then return li.id; end if;
    -- after a car change the readings give no fuel, so the refuelling fee stays with the pump price it was charged with
    if p_key = 'fuel_service_fee' and coalesce(p_amount_cents, 0) = 0 and app.car_changed_on_trip(p_booking) > 0 and (p_by is null or current_setting('app.readings_by_itself', true) = 'on')
       and exists (select 1 from booking_line_items w where w.booking_id = p_booking and w.voided_at is null and w.assessment_key = 'fuel'
                     and coalesce(w.supporting_refs ->> 'receipt_document_id', w.supporting_refs ->> 'pump_cost_cents') is not null) then return li.id; end if;
    -- added by hand and then waived by an Admin: the one worked out by itself does not come back
    if li.id is null and exists (select 1 from booking_line_items w where w.booking_id = p_booking and w.charge_type = any (app.reading_codes(p_key)) and w.assessment_key like 'fee:%'
                                   and w.voided_at is not null and w.void_reason like 'Waived by an Admin%' and coalesce(w.supporting_refs ->> 'note', '') !~* '^in addition') then return null; end if;
  end if;
  if p_key in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee') and coalesce(p_amount_cents, 0) > 0 then
    if app.reading_charged(p_booking, p_key, true) > 0 then
      -- charged by hand: the one worked out by itself stays only when both together are what the readings come to
      if li.id is not null and app.reading_charged(p_booking, p_key) <= app.reading_owed(p_booking, p_key) then return li.id; end if;
      p_amount_cents := 0;
    elsif (p_by is null or current_setting('app.readings_by_itself', true) = 'on') and p_amount_cents > coalesce(li.amount_cents, 0) then
      if (select status::text from bookings where id = p_booking) = 'closed' or app.readings_late(p_booking)
         or (current_setting('app.readings_by_itself', true) = 'on' and app.return_old(p_booking)) then return li.id; end if;
      -- a person reviewed the return: a new charge is theirs to add (booking_readings_write raises the To do)
      if li.id is null and exists (select 1 from condition_reports c where c.booking_id = p_booking and c.kind = 'return' and c.reviewed_by is not null) then return null; end if;
    end if;
  end if;
  -- km or fuel added by hand after the return: it joins what is there while both are within the readings; else it takes the place
  -- of the one worked out by itself that is not billed yet; what is billed or added by hand already is not charged a second time
  if p_key like 'fee:%' and p_charge_type in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee') and coalesce(p_amount_cents, 0) > 0
     and coalesce(p_refs ->> 'note', '') !~* '^in addition' and (select status::text from bookings where id = p_booking) in ('returned', 'closed')
     and app.reading_charged(p_booking, p_charge_type) + p_amount_cents > app.reading_owed(p_booking, p_charge_type) then
    update booking_line_items a set voided_at = now(), voided_by = p_by, void_reason = 'charged by hand instead'
     where a.booking_id = p_booking and a.voided_at is null and a.statement_id is null and a.assessment_key = any (app.reading_codes(p_charge_type));
    if (app.reading_charged(p_booking, p_charge_type) > 0 or app.reading_known(p_booking, p_charge_type))
       and app.reading_charged(p_booking, p_charge_type) + p_amount_cents > app.reading_owed(p_booking, p_charge_type) then
      raise exception '%: % is already on this booking and %. To charge more on top, start the note with "In addition"', f.label, app.fmt_money(app.reading_charged(p_booking, p_charge_type)),
        case when app.reading_known(p_booking, p_charge_type) then 'the readings come to ' || app.fmt_money(app.reading_owed(p_booking, p_charge_type)) else 'its readings are not in yet' end using errcode = '23514';
    end if;
  end if;
  if coalesce(p_amount_cents, 0) = 0 then$n$);

-- damage billed later works the return out again: km and fuel follow the rules of a charge made by itself, not of the Admin who bills the damage
select pg_temp.patch_fn('app.bill_damage(uuid, uuid, timestamptz, text)'::regprocedure,
$o$    perform app.assess_check_in(b.id, '{}'::jsonb, p_admin);$o$,
$n$    perform set_config('app.readings_by_itself', 'on', true);
    perform app.assess_check_in(b.id, '{}'::jsonb, p_admin);
    perform set_config('app.readings_by_itself', '', true);$n$);

-- a return undone: Finance's To do about its charges goes with it
select pg_temp.patch_fn('app.booking_undo_return(uuid, jsonb)'::regprocedure, $o$   where booking_id = b.id and task_type = 'api_prepared_money' and status in ('open', 'in_progress', 'waiting')
     and title ilike '%deposit release%';$o$, $n$   where booking_id = b.id and status in ('open', 'in_progress', 'waiting')
     and ((task_type = 'api_prepared_money' and title ilike '%deposit release%') or dedupe_key = 'readings_review:' || b.id);$n$);

-- what the job did not charge by itself (a car changed on the trip, km a person added before the return) is told to Finance, once
alter function app.return_auto_charges_pre2815(uuid) rename to return_auto_charges_pre7630;
create function app.return_auto_charges_pre2815(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.return_auto_charges_pre7630(p_booking);
begin
  if v is not null then perform app.readings_owed_todo(p_booking, 'once'); end if;
  return v;
end $$;
select pg_temp.copy_grants('app.return_auto_charges_pre2815(uuid)'::regprocedure, 'app.return_auto_charges_pre7630(uuid)'::regprocedure);

-- the km and fuel charges of a returned booking from its readings, as app.assess_check_in works them out; the other findings
-- (late, cleaning, keys, damage) are not touched. A pump price Finance entered stays. p_new false: no charge that is not there yet
create function app.assess_readings(p_booking uuid, p_new boolean) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_km integer := app.booking_km_driven(p_booking);
  v_fs jsonb := app.fuel_shortfall(p_booking);
  v_ev boolean;
  v_energy bigint := coalesce((v_fs ->> 'energy_cents')::bigint, 0);
  v_refs jsonb;
  x record;
begin
  select * into b from bookings where id = p_booking;
  v_ev := v_fs ->> 'kind' = 'charge';
  v_refs := jsonb_build_object('pickup_report_id', (select id from condition_reports where booking_id = p_booking and kind = 'pickup'),
                               'return_report_id', (select id from condition_reports where booking_id = p_booking and kind = 'return'));
  for x in select * from (values
      ('mileage_overage', greatest(coalesce(v_km, 0) - b.km_allowance_total, 0)::numeric, b.overage_cents_per_km::bigint,
        public.calc_mileage_overage(0, greatest(coalesce(v_km, 0), 0), b.km_allowance_total, b.overage_cents_per_km)::bigint,
        format('Mileage overage: %s km driven, %s km included, %s km over', v_km, b.km_allowance_total, greatest(coalesce(v_km, 0) - b.km_allowance_total, 0)),
        jsonb_build_object('km_out', b.odometer_out_km, 'km_in', b.odometer_in_km,
          'photo_ids', (select coalesce(jsonb_agg(p.id), '[]'::jsonb) from condition_report_photos p join condition_reports c on c.id = p.condition_report_id
                         where c.booking_id = p_booking and c.kind in ('pickup', 'return') and p.shot = 'instrument_cluster'))),
      ('fuel', 1, case when v_ev then 0 else v_energy end, case when v_ev then 0 else v_energy end,
        format('Fuel: %s%% at pickup, %s%% at return; %s', b.fuel_out_pct, b.fuel_in_pct, v_fs ->> 'working'), jsonb_build_object('shortfall', v_fs)),
      ('recharging', 1, case when v_ev then v_energy else 0 end, case when v_ev then v_energy else 0 end,
        format('Recharging: %s%% at pickup, %s%% at return; %s', b.fuel_out_pct, b.fuel_in_pct, v_fs ->> 'working'), jsonb_build_object('shortfall', v_fs)),
      ('fuel_service_fee', 1, coalesce((v_fs ->> 'fee_cents')::bigint, 0), coalesce((v_fs ->> 'fee_cents')::bigint, 0), 'Refuelling fee', '{}'::jsonb)
    ) q(key, quantity, unit_cents, amount_cents, description, refs)
  loop
    continue when x.key <> 'mileage_overage' and exists (select 1 from booking_line_items li where li.booking_id = p_booking and li.voided_at is null
                                                          and li.assessment_key = 'fuel' and coalesce(li.supporting_refs ->> 'receipt_document_id', li.supporting_refs ->> 'pump_cost_cents') is not null);
    continue when not p_new and not exists (select 1 from booking_line_items li where li.booking_id = p_booking and li.voided_at is null and li.assessment_key = x.key);
    perform app.set_assessed_line(p_booking, x.key, x.key, x.quantity, x.unit_cents, x.amount_cents, x.description,
      v_refs || jsonb_build_object('fuel_out_pct', b.fuel_out_pct, 'fuel_in_pct', b.fuel_in_pct) || x.refs);
  end loop;
  perform app.compute_booking_split(p_booking);
end $$;

-- ================================================================ 1. the readings of a handover already recorded
-- p {odometer_out_km, odometer_in_km, fuel_out_pct, fuel_in_pct}: only the ones given; p_fill keeps a reading that is there
create function app.booking_readings_write(p_booking uuid, p jsonb, p_by uuid, p_reason text, p_fill boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  n bookings;
  v_days numeric;
  v_charges jsonb;
  v_note text;
  v_changed boolean;
  v_driven integer;
  v_person boolean;
  v_old boolean;
  v_keys constant text[] := array['mileage_overage', 'fuel'];
  v_known boolean[];
  v_was bigint[];
  v_owner boolean;
begin
  select * into b from bookings where id = p_booking for update;
  n := b;
  n.odometer_out_km := coalesce(nullif(p ->> 'odometer_out_km', '')::numeric::integer, b.odometer_out_km);
  n.odometer_in_km  := coalesce(nullif(p ->> 'odometer_in_km', '')::numeric::integer, b.odometer_in_km);
  n.fuel_out_pct    := coalesce(nullif(p ->> 'fuel_out_pct', '')::numeric::integer, b.fuel_out_pct);
  n.fuel_in_pct     := coalesce(nullif(p ->> 'fuel_in_pct', '')::numeric::integer, b.fuel_in_pct);
  if p_fill then
    n.odometer_out_km := coalesce(b.odometer_out_km, n.odometer_out_km);
    n.odometer_in_km  := coalesce(b.odometer_in_km, n.odometer_in_km);
    n.fuel_out_pct    := coalesce(b.fuel_out_pct, n.fuel_out_pct);
    n.fuel_in_pct     := coalesce(b.fuel_in_pct, n.fuel_in_pct);
  end if;
  if (n.odometer_out_km, n.odometer_in_km, n.fuel_out_pct, n.fuel_in_pct) is not distinct from (b.odometer_out_km, b.odometer_in_km, b.fuel_out_pct, b.fuel_in_pct) then
    return jsonb_build_object('changed', false);
  end if;
  if (n.odometer_out_km, n.fuel_out_pct) is distinct from (b.odometer_out_km, b.fuel_out_pct) and not app.handover_past_stage(b, 'pickup') then
    raise exception 'The pickup of booking % is not recorded yet: record it with its readings', b.booking_number using errcode = '23514';
  end if;
  if (n.odometer_in_km, n.fuel_in_pct) is distinct from (b.odometer_in_km, b.fuel_in_pct) and not app.handover_past_stage(b, 'return') then
    raise exception 'The return of booking % is not recorded yet: record it with its readings', b.booking_number using errcode = '23514';
  end if;
  if n.odometer_out_km not between 0 and 2000000 or n.odometer_in_km not between 0 and 2000000 then raise exception 'Check the odometer reading' using errcode = '22023'; end if;
  if n.fuel_out_pct not between 0 and 100 or n.fuel_in_pct not between 0 and 100 then raise exception 'The fuel level is 0 to 100%%' using errcode = '22023'; end if;
  if exists (select 1 from booking_line_items li where li.booking_id = b.id and li.voided_at is null and li.statement_id is not null and li.amount_cents > 0
               and coalesce(li.supporting_refs ->> 'note', '') !~* '^in addition'
               and ((li.charge_type = 'mileage_overage' and (li.assessment_key = 'mileage_overage' or (b.odometer_out_km is not null and b.odometer_in_km is not null))
                       and (n.odometer_out_km, n.odometer_in_km) is distinct from (b.odometer_out_km, b.odometer_in_km))
                 or (li.charge_type in ('fuel', 'recharging', 'fuel_service_fee') and (li.assessment_key in ('fuel', 'recharging', 'fuel_service_fee') or (b.fuel_out_pct is not null and b.fuel_in_pct is not null))
                       and (n.fuel_out_pct, n.fuel_in_pct) is distinct from (b.fuel_out_pct, b.fuel_in_pct)))) then
    raise exception 'Booking % was already billed from these readings, so they stay. If the renter paid too much, refund the difference', b.booking_number using errcode = '23514';
  end if;

  v_known := array[app.reading_known(b.id, 'mileage_overage'), app.reading_known(b.id, 'fuel')];
  v_was := array[app.reading_owed(b.id, 'mileage_overage'), app.reading_owed(b.id, 'fuel')];
  update bookings set odometer_out_km = n.odometer_out_km, odometer_in_km = n.odometer_in_km, fuel_out_pct = n.fuel_out_pct, fuel_in_pct = n.fuel_in_pct where id = b.id;
  -- the job bills these with nobody looking: a mistyped digit is stopped here (a car changed on the trip has two odometers)
  v_changed := app.car_changed_on_trip(b.id) > 0;
  v_driven := app.booking_km_driven(b.id);
  if v_driven < 0 then
    raise exception 'The odometer at the return (%) is lower than at the pickup (%)', n.odometer_in_km, n.odometer_out_km using errcode = '23514';
  end if;
  v_days := greatest(1, ceil(extract(epoch from (coalesce(b.checked_in_at, b.return_at) - coalesce(b.handed_over_at, b.pickup_at))) / 86400.0));
  if v_driven > v_days * 1500 then
    raise exception '% km in % day(s) is not possible: check the odometer readings', v_driven, v_days using errcode = '22023';
  end if;
  update condition_reports c
     set odometer_km = coalesce(case c.kind when 'pickup' then n.odometer_out_km else n.odometer_in_km end, c.odometer_km),
         fuel_pct = coalesce(case c.kind when 'pickup' then n.fuel_out_pct else n.fuel_in_pct end, c.fuel_pct)
   where c.booking_id = b.id
     and ((c.kind = 'pickup' and (n.odometer_out_km, n.fuel_out_pct) is distinct from (b.odometer_out_km, b.fuel_out_pct))
       or (c.kind = 'return' and (n.odometer_in_km, n.fuel_in_pct) is distinct from (b.odometer_in_km, b.fuel_in_pct)));
  -- a report that only waited for its readings is done (with both readings and a photo), so the job can confirm the return
  perform app.handover_settle_report(c.id, p_by, true, null) from condition_reports c
   where c.booking_id = b.id and c.kind in ('pickup', 'return') and c.details_pending and c.odometer_km is not null and c.fuel_pct is not null
     and exists (select 1 from condition_report_photos x where x.condition_report_id = c.id);
  update vehicles set odometer_km = case when v_changed then n.odometer_in_km else greatest(n.odometer_out_km, n.odometer_in_km) end
   where id = b.vehicle_id and coalesce(odometer_km, 0) < case when v_changed then n.odometer_in_km else greatest(n.odometer_out_km, n.odometer_in_km) end;

  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    left(format('Readings: odometer %s to %s km, fuel %s to %s (before: %s to %s km, %s to %s): %s',
           coalesce(n.odometer_out_km::text, '?'), coalesce(n.odometer_in_km::text, '?'), coalesce(n.fuel_out_pct || '%', '?'), coalesce(n.fuel_in_pct || '%', '?'),
           coalesce(b.odometer_out_km::text, '?'), coalesce(b.odometer_in_km::text, '?'), coalesce(b.fuel_out_pct || '%', '?'), coalesce(b.fuel_in_pct || '%', '?'), p_reason), 1000),
    p_by, 'staff', jsonb_build_object('readings', true));
  v_owner := b.booking_type::text = 'owner' and not app.owner_use_bill_on();
  v_old := app.return_old(b.id);
  if b.status::text = 'closed' and not v_owner then
    perform app.assess_readings(b.id, false);  -- a line waiting there goes down with the readings, never up (set_assessed_line)
    v_note := 'The booking is closed: nothing is charged for it.';
  elsif b.status::text = 'returned' and not v_owner then
    -- a person who reviewed the return, or an old return: a person decides on a new charge. A line already there follows the
    -- readings (on an old return only down: another charge, such as a toll, would bill it with nobody looking)
    v_person := exists (select 1 from condition_reports c where c.booking_id = b.id and c.kind = 'return' and c.reviewed_by is not null);
    perform app.assess_readings(b.id, coalesce((app.settings()).booking_return_auto_charges, true) and not v_person and not v_old);
    if coalesce((app.settings()).booking_return_auto_charges, true)
       and app.readings_owed_todo(b.id, 'yes') then
      v_note := app.readings_owed(b.id) || ' Finance has a To do.';
    elsif exists (select 1 from booking_line_items li where li.booking_id = b.id and li.voided_at is null and li.statement_id is null and li.amount_cents > 0
                    and li.assessment_key in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee')) then
      v_note := case when v_old then 'The return is old: Finance bills or waives what is on the booking.' else 'The hourly job bills the charge a day after the return.' end;
    else
      v_note := 'Nothing new is charged for these readings.';
    end if;
  end if;
  -- a charge a person added or priced from the old readings is not left too high by the correction (with the refuelling fee beside it)
  for i in 1..2 loop
    if v_known[i] and app.reading_owed(b.id, v_keys[i]) < v_was[i] and app.reading_priced(b.id, v_keys[i]) > 0 and app.reading_charged(b.id, v_keys[i]) > app.reading_owed(b.id, v_keys[i]) then
      raise exception '% of % was set by a person on booking % and these readings come to %: lower or waive that charge first', case i when 1 then 'A km charge' else 'A fuel charge' end,
        app.fmt_money(app.reading_charged(b.id, v_keys[i])), b.booking_number, app.fmt_money(app.reading_owed(b.id, v_keys[i])) using errcode = '23514';
    end if;
  end loop;
  select jsonb_agg(jsonb_build_object('charge', li.charge_type, 'amount_cents', li.amount_cents, 'hst_cents', li.hst_cents) order by li.charge_type) into v_charges
    from booking_line_items li where li.booking_id = b.id and li.voided_at is null and li.statement_id is null
     and li.assessment_key in ('mileage_overage', 'fuel', 'recharging', 'fuel_service_fee');
  return jsonb_build_object('changed', true, 'odometer_out_km', n.odometer_out_km, 'odometer_in_km', n.odometer_in_km, 'fuel_out_pct', n.fuel_out_pct, 'fuel_in_pct', n.fuel_in_pct,
    'km_driven', v_driven, 'km_included', b.km_allowance_total, 'charges', coalesce(v_charges, '[]'::jsonb), 'note', v_note);
end $$;

create function app.booking_readings_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
begin
  if not (app.user_runs_fleet(p_by) or app.user_runs_finance(p_by)) then raise exception 'An Admin, Fleet or Finance corrects the readings' using errcode = '42501'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_reason is null or length(v_reason) < 3 then raise exception 'Say where the readings come from' using errcode = '22023'; end if;
  return app.booking_readings_write(b.id, p, p_by, v_reason);
end $$;

-- ================================================================ 2. the one screen, on a pickup or return already recorded
select pg_temp.patch_fn('app.handover_one_screen_pre0910(uuid, jsonb)'::regprocedure,
$o$  if c.completed_at is not null then$o$,
$n$  -- 7630 (REQ-1219): recorded before, its report still open or never made: the photos and readings join it
  -- a field person: only on a booking of theirs (2815)
  if app.handover_past_stage(b, v_kind) and (c.completed_at is null or v_km is not null or v_fuel is not null)
     and coalesce(app.user_is_field(p_by), false) and not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'sales', 'cs'))
     and not app.field_handled(p_by, b.id) then
    raise exception 'Booking % is not one of your jobs: ask Fleet to give it to you', b.booking_number using errcode = '42501';
  end if;
  -- the readings of a trip already recorded are money: an Admin, Fleet, Finance or the field person of the job adds them
  if app.handover_past_stage(b, v_kind) and not (app.user_runs_fleet(p_by) or app.user_runs_finance(p_by) or coalesce(app.user_is_field(p_by), false))
     and ((v_km is not null and case v_kind when 'pickup' then b.odometer_out_km else b.odometer_in_km end is null)
       or (v_fuel is not null and case v_kind when 'pickup' then b.fuel_out_pct else b.fuel_in_pct end is null)) then
    raise exception 'Leave the odometer and fuel empty: Fleet adds the readings of a trip already recorded. The photos can be added' using errcode = '42501';
  end if;
  if c.completed_at is null and app.handover_past_stage(b, v_kind) then
    if c.id is null then
      insert into condition_reports (vehicle_id, booking_id, kind, performed_by, performed_by_role, performed_at, details_pending, recorded_now, renter_present)
      values (b.vehicle_id, b.id, v_kind, p_by, 'staff', case v_kind when 'pickup' then coalesce(b.handed_over_at, b.pickup_at) else coalesce(b.checked_in_at, b.return_at) end,
              true, jsonb_build_object('by', p_by, 'at', now(), 'reason', 'Added after the trip'), false) returning * into c;
    end if;
    v_n := app.report_add_photos(c.id, b.id, v_photos, p_by);
    -- the renter's own photos of the same moment join the report, as they do when it is recorded here
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_renter
      from self_handovers s, jsonb_array_elements(s.photos) x where s.booking_id = b.id and s.kind = v_kind and s.status = 'review';
    if jsonb_array_length(v_renter) > 0 then
      v_n := v_n + app.report_add_photos(c.id, b.id, v_renter, (select submitted_by from self_handovers where booking_id = b.id and kind = v_kind order by submitted_at desc limit 1));
      update self_handovers set status = 'applied', condition_report_id = c.id where booking_id = b.id and kind = v_kind and status = 'review';
      perform app.resolve_tasks(array['self_handover_review'], b.id, p_by, 'Recorded on one screen with the renter''s photos');
    end if;
    perform app.booking_readings_write(b.id, case v_kind when 'pickup' then jsonb_build_object('odometer_out_km', v_km, 'fuel_out_pct', v_fuel)
                                                         else jsonb_build_object('odometer_in_km', v_km, 'fuel_in_pct', v_fuel) end, p_by, 'Added on one screen', true);
    -- readings that were on the booking before this report was made
    update condition_reports x set odometer_km = coalesce(x.odometer_km, case v_kind when 'pickup' then bk.odometer_out_km else bk.odometer_in_km end),
           fuel_pct = coalesce(x.fuel_pct, case v_kind when 'pickup' then bk.fuel_out_pct else bk.fuel_in_pct end)
      from bookings bk where x.id = c.id and bk.id = b.id;
    select * into c from condition_reports where id = c.id;
    perform app.handover_settle_report(c.id, p_by, c.odometer_km is not null and c.fuel_pct is not null
      and exists (select 1 from condition_report_photos x where x.condition_report_id = c.id), v_note);
    return jsonb_build_object('report_id', c.id, 'added', true, 'photos', v_n, 'booking_status', b.status);
  end if;
  if c.completed_at is not null then
    if app.handover_past_stage(b, v_kind) then
      perform app.booking_readings_write(b.id, case v_kind when 'pickup' then jsonb_build_object('odometer_out_km', v_km, 'fuel_out_pct', v_fuel)
                                                           else jsonb_build_object('odometer_in_km', v_km, 'fuel_in_pct', v_fuel) end, p_by, 'Added on one screen', true);
    end if;$n$);

-- ================================================================ 3. the door and the connector
-- one more wrapper around the door runs out of stack: the branch goes at its start (7542)
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call = 'ops_do' and p_name = 'booking_readings_set' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.booking_readings_set(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

alter function app.api_action(text) rename to api_action_pre7630;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'correct_readings' then '{"call":"ops_do","name":"booking_readings_set","target":"booking"}'::jsonb
    else app.api_action_pre7630(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7630(text)'::regprocedure);

revoke all on function app.car_changed_on_trip(uuid), app.reading_codes(text), app.reading_charged(uuid, text, boolean), app.reading_owed(uuid, text), app.reading_priced(uuid, text), app.return_old(uuid), app.reading_known(uuid, text), app.readings_late(uuid), app.readings_owed(uuid), app.readings_owed_todo(uuid, text), app.readings_todo_follow(), app.return_auto_charges_pre7630(uuid), app.assess_readings(uuid, boolean), app.booking_readings_write(uuid, jsonb, uuid, text, boolean), app.booking_readings_set(uuid, jsonb),
  app.api_action_pre7630(text) from public, anon, authenticated;
grant execute on function app.car_changed_on_trip(uuid), app.reading_codes(text), app.reading_charged(uuid, text, boolean), app.reading_owed(uuid, text), app.reading_priced(uuid, text), app.return_old(uuid), app.reading_known(uuid, text), app.readings_late(uuid), app.readings_owed(uuid), app.readings_owed_todo(uuid, text), app.readings_todo_follow(), app.return_auto_charges_pre7630(uuid), app.assess_readings(uuid, boolean), app.booking_readings_write(uuid, jsonb, uuid, text, boolean), app.booking_readings_set(uuid, jsonb),
  app.api_action_pre7630(text) to service_role;

-- GUIDES 7630 START
select app.guide_release_section('admin', 'requests-offers-and-bookings', 'chapter', 'people-and-access', 'A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.

## Bookings now: what is out, coming back and owed

Open **Bookings**. It opens on **Now**, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.

1. The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.
2. **Out now**: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with **Call** and **Text**, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.
3. A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with **Out (pickup not recorded)**. The car most likely left. Press **Mark picked up**: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter''s signature (or an Admin''s reason), the agreement''s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.
4. **Coming back**: overdue, today and tomorrow, by the time each is due.
5. **Going out**: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).
6. **Money due**: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).
7. **Free now**: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners'' cars are counted apart.

> Good to know: Placeholder bookings never show on Now.

### Payment plans

A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the **Payment plan** card on Overview or Money, and press **Change the plan**. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows **Insurer billed** and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.

## All bookings

The **All bookings** tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). **Out now** shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with **Call** and **Text**, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.

## The request queue

Open **Bookings** > **Requests and offers**. The oldest waiting request is at the top.

1. The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.
2. One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with **Call** and **Text**, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: **Turn into offer**, **Follow up** or **Open**. **Decline** sits beside **Turn into offer**.
3. Waiting shows how long the renter has waited ("12 min", "3 h", "2 days"); red means past the first reply target (5 minutes, set in Program settings). **Promise** counts down the 2 hours the site promises the renter.
4. Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; **Active** always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing > Leads > Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.

![](/guides/img/admin-02-requests-desktop-6521282d.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/requests; pins: 1 38.9 29.9, 2 22.2 43.3")

> Good to know: A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless "Email the renter when their request expires that way" is on in Program settings.

## Answer a request with an offer

1. **Turn into offer** opens the Review and offer tab. Anything to look at first is at the top: no Ontario main driver, a price line that sending would change, and other open requests or offers for the same renter or car and dates (an Admin can **Decline** a request there). The tab shows the request as the renter sent it. The offer is already filled in from the request and the rate sheet: the price is on the right.
2. Nothing to change? Go to the message. To change the car, the dates, the rate type, the places, the rates and fees, the deposit or extras, open Change the car, dates, price or extras (only if needed). A place changed away from a delivery or a collection takes its fee box and its fee with it.
3. The price on the right updates as you change things. Above the button, one line says what the renter gets: the car, the dates, the total due at booking, and whether the car is free.
4. Add a message, then press **Send the offer**, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options, inside the change section.

![](/guides/img/admin-03-booking-review-desktop-353f3707.jpg "desktop; size: 1200 1550; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 1 5.0 6.5, 2 7.5 45.8, 3 74.2 42.6, 4 76.7 98.1")

5. Changed fields but not ready to send? Press **Save without sending**. The panel "The offer as the renter sees it" shows the result.
6. Can''t do it? Press **Decline** and fill in Reason and any alternative.
7. Need an answer first? Press **Ask the renter** to send a question.

![](/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg "desktop; size: 500 80; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 6 41.2 52.5, 7 18.0 52.5")

Opening a request takes it for you: everyone else sees "Being answered by" your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press **Take over** to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.

## Send an offer without a request

Press **Send an offer** at the top of Bookings, or **Send an offer without a request** on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.

The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press **See every line**). What most offers never need is under each step''s **More options**, which stays open while something in it is used.

1. **Who is renting and when**: find the renter by name, phone or email, or press **Not on file? Add a new customer** (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.
2. **Which car**: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.
3. **Where they pick up and return**: at our location, we deliver or collect (the address and distance), an airport or the owner''s location. The fee each one makes shows under it, Automatic or Set by hand.
4. **How damage is covered**: the renter''s own insurance, a credit card or the Protection Plan. Its price can be changed in the Fees table under The price.
5. **Extras**: add-ons, when the car has any.
6. **The price**: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and **Fees**: one table, every fee in the order a lower price cuts it (young driver, Protection Plan, then the rest). Type a new amount in its box to set it by hand; **Reset to automatic** undoes it. Below: how it is paid (card online and a card hold unless you change it under More options).
7. **Send it**: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner''s view, who found the client (an Admin) and the internal note. Above the button, **Ready to send** or **Missing:** with what is left; press Send and each missing field says what it needs. Press **Send the offer to** the renter, or **Save without sending** to keep it as a request for later. **The offer as the renter sees it** is under the price.

> Good to know: Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.

> Good to know: It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No "request received" email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.

## Change an offer that is out

The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open **More actions** on the booking and press **Edit the offer**.

1. Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.
2. Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.
3. Press **Send the update**: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press **Save without sending** and tell them yourself. After you save, the screen shows the offer as saved.
4. A confirmed booking is changed with **Change the booking** (Propose a change, below).

> Tip: No need to withdraw first. **Withdraw the offer** is only for taking it back for good; **Send again, later expiry** gives the renter more time, and **Renter approved by phone** records a yes given on a call.

## Edit a booking that has started

On a confirmed, on-trip or returned booking (an Admin: a closed one too), press **Edit** at the top of the booking, or **Extend** for a new return only.

1. Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking''s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.
2. Type why, if you like, and tick **Email the renter what changed**, or leave it off for a silent correction. Press **Show the effect**: the dates, rental, total and deposit before and after show, nothing saved yet. Then press **Save the changes**.
3. What is open now shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, **Charge** the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.

> Good to know: Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking''s history. A closed booking''s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.

In the form, type the **Daily rate** and the rental charge follows (the days of the booking times the rate); type one of the two, not both. A car that is not in the fleet is typed in under the car list with **The car is not in our fleet: add it**; it is not on our insurance until an Admin confirms it.

## Restore a version of a confirmed booking

Once a confirmed booking has been changed, Overview, in the folded **Edit the booking** section, shows **Versions of this booking**: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.

1. Find the version to go back to (its dates, days, car, rental charge and total are listed) and press **Restore this version**.
2. The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.
3. Type why, tick **Tell the renter what changed** if they should know, and press **Restore version** with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.
4. It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.

> Good to know: The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.

## Fees, a forgotten fee and the balance

On the booking''s Money tab, Fees lists each fee. Press **Change or add a fee**.

1. Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.
2. Press **Save the fees**. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.
3. The renter is emailed what changed, unless you turn off Tell the renter by email. A dearer fee is a balance with a Pay button on their booking; a lower one is a credit that waits in Finance for approval. While an offer is out, its next version goes to them instead. On a returned, cancelled or expired booking, **Charge with an invoice** bills a fee on an invoice of its own with its pay link; the renter also finds it on Your trips.

> Good to know: Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on. To remove a fee, type 0 and the reason: an Admin removes a charge of its own or the short-notice upcharge even on a confirmed or on-trip booking.

> Good to know: Changing the amount of a line on the Money tab changes the booking''s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with **Change the total**: the difference goes on the rental charge.

## A renter with only a debit or prepaid card

A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.

1. On the booking''s Money tab, press **Allow debit and prepaid cards for this booking** and type the reason. Who and when are kept, and the change is in the booking''s history.
2. The booking''s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.
3. **Require a credit card again** turns it off.

The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, **Card types accepted**, can open debit and prepaid cards to every booking.

## Correct a renter''s details

On the renter''s page (People, Renters) or on any of their bookings, **Edit renter**.

1. Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.
2. A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick **Email the renter a link to set a password** to send one there. Unsigned agreements and offers go to the new address.
3. Press **Save the renter**. An email that another renter has is refused with their name; the same phone is a warning.
4. The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. **Merge into this record** moves the other record''s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.

## The Money tab: Rental charges and Security deposit

The booking''s Money tab opens on a strip with the three numbers that matter: **Rental due**, **Deposit** (one word: Not collected, Held, Charged, Released or Partly kept) and **Total paid**. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.

**Rental charges**: each line of the price and the total, Paid, then Balance due.

1. The one main button, Collect (the amount) rental: choose how. **The card on file** charges it now (Finance or an Admin); **A payment link by text** or **A payment link by email** sends the renter the secure card form; **On this device: hand it to the renter** opens it for the renter to type; **Cash, e-Transfer or another way (record it)** records money received (an e-Transfer, cheque or transfer needs its reference). An e-Transfer sent to CarmaCars records itself: the bank''s email is matched to its booking within minutes and split between the rental and the deposit. Do not record it by hand; the site refuses the same e-Transfer twice. When the booking is not certain, you get one To do with the best guess. For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer''s part and money already received another way are left out). The renter gets a receipt; **Print** prints one to hand over.
2. **A later charge** (before the return): on the card on file, by a link, on this device, or recorded. Choose the **Reason** from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter''s receipt shows the reason.
3. A renter''s card is saved by itself when they pay by card. The fees (**Change or add a fee**), failed card payments (**Paid another way**), payments received another way and **Refund** sit in this panel too. The history lists rental payments only.
4. An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press **Confirm the booking**).

**Security deposit**: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.

1. Not collected: the one main button, Collect (the amount) deposit. **Hold on the card on file** places the hold now (Finance or an Admin); **A deposit hold link by text** or **A deposit hold link by email**, or **A hold on this device: hand it to the renter**; **Charge the card on file as the deposit** only when no hold can be placed; **Cash or e-Transfer (record it)**. The rental balance is not touched.
2. Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says **Deposit link texted** and when it was opened. No mobile number, or the text not sent: a task **Deposit link not sent**. **Settings**, then Site settings, Deposit link by text: on or off, and the hours.
3. Held, while the car is out: **Release** (an Admin, with the reason), **Keep part (damage/fees)** with the amount and the reason from the list, or **Re-authorize the hold** on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert **Deposit hold not re-authorized**.
4. **Hold expired**: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and **Charge the card on file instead** opens the later charge with the amount and the reason filled in.
4. After the return: **Settle the deposit** (below).
5. **Waive the deposit** (an Admin, before it is taken), **Change the debit deposit** (any amount of 0 or more, with a reason; 0 waives it, empty means the standard multiple), and **Allow debit and prepaid cards for this booking** sit in this panel. The history lists deposit payments only. **Change the deposit amount** on a deposit held on a card places the new hold first and releases the old one after it. If the card refuses, nothing changes.
6. A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press **Returned** with the reference or receipt number.

> Good to know: Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.

## Settle the deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: **Keep the whole deposit (damage)** turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. **Bill damage** adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## A booking

Open **Bookings** > **Bookings**, then a booking number. Or type the number in the search box.

1. Tabs: Overview, Money, Changes, History, and Drivers and documents.
2. At the top, one summary: the dates and places, the car, the renter, the days, the total and who pays. Overview shows it once; the price lines are folded (the Money tab has the payments). Edit the booking (with its versions), Renter details, the Billing schedule and the request with its offers are folded sections: open the one you need.
3. Open tasks for this booking show only when there are some. The Protection card says how damage to the car is covered: **Change protection** shows the three options side by side, each with its price change and the new total. Pick one, add what it needs and the reason, then press the Switch to button.
4. Top right: **Email the renter** and **More actions**, the menu with **Edit the offer**, **Stop blocking the calendar**, **Cancel for the renter**, **Cancel by CarmaCars** and the rest.
5. Under the booking number: **Next step**, what happens next and who does it, with one button for that step (for example **Send the offer**, **Sign on this device** or **Check in the car**); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.

![](/guides/img/admin-04-booking-desktop-b56b668a.jpg "desktop; size: 1440 960; address: carmacars.ca/admin/bookings/CC-10065; pins: 2 50.0 46.6, 4 85.4 14.5, 5 22.9 26.8")

## Check a car out or in

From the booking, with your phone or a tablet: the same checklist field staff use.

1. A confirmed booking shows **Check in (pickup)** under Check-in, check-out and signing; a booking on rent shows **Check out (return)**. Today lists the check-ins and check-outs due, each with **Check in** or **Check out**.
2. The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.
3. Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.
4. A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press **See the photo report**.

> Tip: Fleet, Sales and Customer service check cars out and in the same way from their own booking page.

## The photo report, late returns and the return charges

Under Check-in, check-out and signing, press **Photo report**.

1. The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.
2. At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see "A late return is a choice"). The fuel is a suggested line: the car''s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.
3. Not charging one? Press **Waive** beside it and give the reason: it stays waived if the charges are worked out again.
4. The time was wrong? Press **Correct the check-out time** (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times.
5. The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.

### The renter says the car is back

Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap **I''ve returned the car** link, and the renter''s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows **Returned, waiting for confirmation**, and Fleet gets an urgent To do: "The renter says the car is back".

1. Open the booking. The card **The renter says the car is back** shows what the renter gave, marked renter-provided, with their photos.
2. Check the car: the return place, the tracker, the photos.
3. Press **Confirm** to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter''s photos join the check-out report.
4. Or press **Deny** and say why. The renter gets your reason by email and text, and the overdue notices start again.

Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.

## Signatures on the spot, or by link

The renter or an additional driver signs the rental agreement on your device, or on their own phone.

1. While a signature is missing, the booking shows **Sign now on this device**, **Email the signing link** and **Text the signing link**.
2. No agreement made yet (the renter has not saved their details at home)? **Sign now on this device** still shows: press **Prepare the agreement to sign now** and it is made on the spot.
3. **Sign now on this device**: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press **Hand the device to** and their name.
4. They read both agreements (CarmaCars'' and Blind Spot''s), tick the statements and sign. Then **Back to the staff view** for the next signer.
5. The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy''s signature record page.

## Rental agreements: every version, every field

The booking''s Rental agreements card: the current version of CarmaCars'' and Blind Spot''s agreements, every earlier one, and what is still blank.

1. Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.
2. A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows "Agreement v3 waiting for signature". A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.
3. Check-in makes the "as picked up" copy (time out, km out, fuel out, the car''s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.
4. **Every version** lists each one with what changed and both PDFs. **Resend the signing links**, or press the button with their first name beside it to have them sign on your phone or tablet.
5. The card lists what the agreements still print blank (a licence expiry, the insurer''s policy number, the insured vehicle, a VIN). Type the values and press **Save the missing fields**: the agreements follow.
6. Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press **Override**; the reason is in the booking''s history.
7. **Make the agreements again** checks both against the booking at once (they also follow every change by themselves).
8. **Edit the wording** (Admin only) changes CarmaCars'' agreement text for this booking: press **Change** beside a clause, edit its text, say why and press **Save the wording**; **Add** writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot''s form (the insurer''s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and **Every version** shows each clause before and after.

## Signing that holds up in a dispute

Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner''s link, the partner, investment and staff agreements.

1. The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press **Verify by code (optional)**, and Program settings, E-signing, **ask for a one-time code** makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.
2. They say they read the documents, initial the key terms (each initials box is saved with **Save initials**; **Clear** takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.
3. Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement''s three confirmations, Form C''s acknowledgments, Schedule C, the staff agreement''s confidentiality), two consents and the drawn signature. Form C''s witness still types their name beside the owner.
4. Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at `carmacars.ca/verify`.
5. Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: **Settings** > **Program**, Esign typed fallback.

## Card disputes: the evidence pack

Everything that proves the rental, in one PDF for the card dispute.

1. When a card payment is disputed, the evidence pack is built by itself from the card dispute notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks when the processor gives them. To do gets an urgent task.
2. Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider''s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.
3. The cover letter is written for the dispute''s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.
4. Photos are made smaller to fit 4.5 MB, never left out.
5. Open the booking: the Rental agreements card shows the pack. Press **Download** to check it, then press **Send to Airwallex** on the Dispute evidence pack before the evidence date: the renter''s licence and selfie, the condition report photos and the rental facts go to Airwallex on the dispute itself, and the pack is marked submitted. For a pack that goes elsewhere (a bank, an insurer, small claims), send the PDF there and press **Mark submitted**. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.
6. **Build the dispute evidence pack** makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds **Dispute pack: e-Transfer or cash renter**, **Pack for insurer billing** or **Small claims court bundle** (download it).
7. To set the deadline: on the Rental agreements card open **Dispute evidence pack**, choose the **Evidence deadline** and press **Prepare the pack**. The checklist shows what it holds: the renter''s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.
8. Another person''s ID (the renter''s partner, a second driver): type **Whose ID** (for example "Partner: full name"), choose the **Photo of the ID** (JPEG or PNG) and press **Add the ID**. It is kept with the booking and the pack is built again with it, beside the renter''s licence and selfie.
9. **Download the pack** to check it, then press **Send to Airwallex** before the deadline (or send it where it goes and press **Mark submitted**). Only an Admin sends or marks it.

## Evidence for every fee

Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:

| Fee | Evidence |
| --- | --- |
| Late return | The return time, the Tracker location at the return, the late notices sent |
| Kilometres, fuel | The readings at pickup and return, and the pickup and return photos |
| Toll | The 407 statement line, and the Tracker route |
| Ticket | The ticket notice PDF |
| Speeding | The Tracker speed readings and map |
| Smoking, cleaning | The guided photos (3 or more) and a written description |
| Damage | The close-ups at the return, compared with the pickup photos |
| Non-return, improper return, theft | The Tracker, the notices, the tow, impound, police or repossession receipts |
| Tires and roadside | The provider''s invoice and photos |
| Add-ons, young driver, delivery | The booking record and the signed clause |

1. A fee whose evidence is missing shows **Needs evidence: not charged yet** on the booking''s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled "Field:"), Fleet or Finance with exactly what to capture.
2. Press **Attach evidence** on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.
3. Until it is complete the fee stays off the renter''s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.
4. An Admin may press **Charge without evidence** with the reason; it is kept on the line, in the booking''s history and in a dispute pack.
5. It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.

## Return charges

On the Money tab, **Add a return charge** (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars'' revenue, not the owner''s:

- Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.
- Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.
- Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.
- Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter''s. "Roadside assistance included" on the site stays true: the line is included, the service costs are the renter''s.

A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.

## The licence before an offer is accepted

Front, back and a selfie, from the request on.

1. After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.
2. The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.
3. Review the images as usual with **Review documents**: the card Renter documents is on Review and offer too.
4. The switch is in **Settings** > **Program**, Booking requests and offers: Booking licence required (on), with the selfie (on).

## The licence reader

Every licence photo is read on upload: the back''s barcode first, else the vision model.

1. The renter''s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.
2. **Review documents** shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver''s Ontario licence. Staff still approve.
3. **Settings** > **Program**, Driver''s licence reader: **Approve automatically when every check passes** (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.
4. **Primary driver must hold an Ontario licence** (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs "Primary driver: Ontario licence needed" and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, **Let it go (staff) or undo (Admin)**: undo puts the first main driver back; let it go needs a reason.

> Tip: What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.

## Renter documents: licence and proof of coverage

A renter''s licence photos, selfie and proof of coverage (OPCF 27 or a credit card''s rental coverage) are checked before the handover. You check them yourself; no task is needed.

1. A booking with documents waiting is a line on To do: "Check ''s documents for booking ", marked Now when the pickup is within two days. Press **Review documents**.
2. The pop-up shows each driver''s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.
3. What to check is written once at the top. One wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**: they are asked for a new one.
4. Then press **Approve all**: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under **Other documents**. Anything the system refuses is named with the reason.
5. The same pop-up is on the booking: the card Renter documents (**Review documents**) on Overview and on Drivers and documents.
6. A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has **View**: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads **Removed on** and the date, with nothing to open. Owners never see these documents.

> Good to know: The site checks each licence by itself: the photos, the name, the date of birth, the expiry, the class and the province. It asks the renter for what is missing, and the person at the handover compares the face. You get a To do, "allow this licence or not?", only when the renter was asked and the licence still may not drive within a day of the pickup, or when the face does not match.

> Tip: Each opening of a renter''s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says "checked in person". Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer''s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.

## Payments by day

**Money** > **Payments**, the **By day** tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.

1. Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press **Show**.
2. Totals by method and for each day; cards read as the card and its last four digits, never a code.
3. The cash drawer: expected (cash in less cash given back) against the count Finance records with **Record the count**; a difference shows over or short.
4. Refunds waiting: every refund asked for anywhere with the policy maths. **Approve** or **Decline** with the reason in the row, then **Issue the refund**.
5. **Export CSV** for the bookkeeper.

## Propose a change to a confirmed booking

The renter gets an email and answers on their booking. The calendar moves only when they accept.

1. Open the booking''s Changes tab. Under Propose a change, set the new pickup, return or car.
2. Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.
3. Write the Reason, for the renter. They read it.
4. Press **Preview the price**, then **Send to the renter**.

![](/guides/img/admin-05-booking-changes-desktop-97008b21.jpg "desktop; size: 1200 520; address: carmacars.ca/admin/bookings/CC-10065?tab=changes; pins: 1 17.5 33.7, 2 9.2 50.0, 3 38.3 71.2, 4 12.9 91.9")

## Who a booking is credited to

Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.

1. A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.
2. To give it to someone else, press **Reassign**, choose who (or Nobody), say whether they sourced the client and write the reason. The booking''s history and the audit log keep it, and the deal stays in the same week and month.
3. Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.
4. Someone said they sourced a website request? The credit line shows the claim: press **Credit them** or **Not theirs**, with a reason.
5. A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press **Mark reviewed** once you have looked at it.

> Good to know: A request keeps the lead-time adjustment of the moment it came in ("Short-notice pricing +10%" or "Booked ahead −5%"), through the offer and the payment. To change it, open the booking''s review screen, **More options**, **Lead-time pricing (%)**: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.

> Good to know: The rental never goes below the car''s minimum daily rate or above its maximum (its price limits, set by the owner or on the car''s Rates tab), whatever the discount, promo code or lead-time pricing: a line "Minimum daily rate for this car" or "Maximum daily rate for this car" brings it back. Only an Admin allows a price outside them: **More options**, **Allow a price outside the car''s price limits (Admin only)**, with the reason.

> Tip: The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.

## Review requests

Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.

| Message | When |
| --- | --- |
| Mid-trip check | Rentals of 2 days or more, 24 hours after the pickup: "How is the car? Reply or call if anything is off." No review ask. |
| Review request | 1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google. |
| Reminder | 24 hours after the request. |
| Final follow-up | 7 days after the request. Nothing more after it. |

1. The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.
2. **Ask for a review** sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.
3. On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press **Send anyway** to send it now.
4. **Mark reviewed** stops the messages when the renter tells you they already reviewed.

The messages also stop by themselves when the renter presses "I already left a review", leaves a review on the site, unsubscribes, or a Google review is matched to them. **Bookings** > **Reviews** has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.

> Tip: The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees "Something wasn''t right? Tell us directly".

## What the owner sees, and owner deductions

Each booking on an owner''s or partner''s car shows the card What the owner sees at the top of its page.

1. **Hide from the owner** keeps the booking''s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.
2. **Show to the owner** shows it now. Approving the statement shows every hidden booking on it by itself.
3. Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder''s or the owner''s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.
4. Add a rental and Send an offer have What the owner sees. It starts from Settings > Program, Owners and fleet: Owners see a booking''s revenue (right away by default).
5. On the Money tab, Owner deductions on this booking: **Add a booking expense** (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.
6. **Set the Revenue Share for this booking** applies within the car''s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. **Back to the car''s terms** undoes it.
7. Add a rental has the same under The car''s owner.

> Good to know: The owner''s statement carries each booking that counts toward the owner''s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with "Counts toward the owner''s revenue" off. The booking page says when a booking is not part of the owner''s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.

## Email the renter or the adjuster

Press **Email the renter** at the top of a booking, or open its **Messages & history** section.

1. Write a **Subject** and a **Message**, or pick a **Quick reply** to start from (Settings > Quick replies keeps them).
2. Press **Email the renter**. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.
3. On a booking an insurer pays, choose **From**: CarmaCars, or Blind Spot Car Rental (insurance). **Email the adjuster** writes to the adjuster''s email on the booking (Insurance claim), always from Blind Spot Car Rental.

The **Messages & history** section is the booking''s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.

> Good to know: Emails go out through the same daily limit as every email (the line under the form shows today''s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from **People** > **Renters**, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.

### Record the pickup or the return now (details later)
When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking''s **Check-in, check-out and signing** card has **Record the pickup now (details later)** on a confirmed booking and **Record the return now (details later)** while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task **Add the photos and readings for CC-...**. A car overdue or due back today also has **Returned**: on the To do list (Check-ins and check-outs today), on Bookings > Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter''s signature on the check-in report an Admin''s reason too. Later, **Add the check-in (or check-out) photos and readings** opens the usual checklist (photos, readings, your signature): the task closes when it is saved.

The Agreement card says **Waiting for the renter''s details** when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.

### Find a booking
**Bookings** has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter''s or a driver''s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.

### Record a card payment taken outside the site
A card taken in the Airwallex dashboard, outside the site, is recorded on the booking''s **Money** tab with **Record card payment**.

1. Choose what it paid: **Rental and fees**, **Rental**, **Fees**, **Later charges** or **Deposit hold**, and where it was taken.
2. Type the **Last 4 digits** and the amount. An Airwallex payment id (int_..., from the payment in the Airwallex dashboard) is optional for a payment: press **Look up** and the amount and last 4 digits are checked against Airwallex.
3. Press **Record it**. A payment confirms a booking waiting for payment, as any payment does.

> Good to know: A deposit hold needs its Airwallex payment id, so it can be captured or released from **Settle the deposit**. It is recorded as held, with the usual release reminders. A deposit hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.

### Link a payment taken outside the platform
A charge or a card deposit taken in the Airwallex dashboard or through an Airwallex payment link is linked to its booking by an Admin, on the booking''s **Money** tab: **Link a payment taken outside the platform**, in the rental panel or the deposit panel.

1. Paste the Airwallex payment id (int_..., from the payment in the Airwallex dashboard). **Look up** shows what Airwallex says: the amount, paid or a hold, and the card.
2. Press **Link as a rental payment** or **Link as the deposit**.

> Good to know: It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured.

### Credit card coverage: the same card
When the renter''s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box **This is the same card**. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press **Allow another card** and give the reason (an Admin).

## Booked as soon as the renter accepts (release 28)

A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car''s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: **Booked, payment due** and **Pickup not recorded**. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.

- **Booked, payment due** To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.
- Record the pickup To do: a pickup time that passed with nothing recorded, as before.

When you send an offer, **The offer as the renter sees it** sits right under **Send the offer**: check it before you press it.

## Changes after signing: an amended agreement, no new signature

The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked **Amended** with the date, carrying the renter''s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).

## Check-in and check-out on one screen

On the booking page, **Check in (pickup)** and **Check out (return)** are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) are shown as a plain list to guide you: nothing to tick. Nothing is required but the time; the renter''s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.

## Type into the Blind Spot agreement

On the **Rental agreements** card, **Type into the Blind Spot agreement** shows each box as the form prints it. Change a value and **Save the corrections**: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. **Preview the filled form** opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&LDW and PAP/PEC. A box you typed shows the **Original** the form printed, and **Edit log** lists every change with who made it and when. Typed charges do not change the totals: change the booking''s fees to change what is billed.

## Reopen an expired offer (release 28)

An expired offer reopens in one click: **Reopen offer** on the booking or on the **Expired** filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press **Ask to reopen this offer**: you get the To do "Renter wants expired offer reopened" and an alert, as for a new request.

An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say **Pickup time has passed: update it** and do not send until you move the pickup.

## One booking page, six sections (release 31)

A booking has six sections: **Overview** (the next step; the review and offer while it is being arranged), **Money**, **Drivers & documents** (with the agreement), **Car & handovers** (the check-in and check-out, the photo report, signing on this device, what the owner sees), **Messages & history** (with the review request) and **Claims & extras** (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.

Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have **Claims & extras**; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.

Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. **Clear** removes every filter; the last one you used comes back next time on this device.

## Charge the renter after the return

Once the car is back, the Money tab has one action for everything owed after the trip: **Charge the renter**.

1. Press **Charge the renter**.
2. Choose the **Reason** from the list and add a note if it helps (Other needs its note). Enter the **Amount**.
3. Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.
4. Press **Charge $...**. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.

**Release** stays its own button. The renter''s receipt shows the reason.

## A deposit charged to a debit or prepaid card

When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the **Card processing fee for a debit deposit** (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab''s history and the receipt show it; the deposit refund returns the deposit only.

## What the renter sees still to do

While a booking waits to be signed and paid, the Next step quotes the renter''s own Sign and pay card, for example: The renter sees: "Two steps left: sign the rental agreement, then pay $...". Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.

## Override a pickup or a return that must go ahead (release 33)
Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show **What stops the pickup now** (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement''s claim details, the tracker; at a return, an odometer lower than at pickup.

1. Press **Override and record the pickup** (or the return).
2. Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.
3. Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking''s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.

When staff (Fleet, customer service, Sales, field staff) need it, they press **Ask an Admin to override the pickup** (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press **Approve** (one tap) and it is recorded with the time they entered, or **Decline** with a note. The request also shows on the booking page, with Approve and Decline.

## Record a past trip (release 33)
A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press **Record a past trip**. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in **Returned**, the late return charges follow the actual return time, and the deposit can be settled. The car''s status today is left as it is, and the renter is not sent a "your rental started" email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.

## Book it now: an offer that is a booking at once (release 33)
When you send an offer (answering a request, or **Send an offer** without one), tick **Book it now (no renter approval)** above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the **Sign and pay** page to sign and pay (the "approve your offer" email is not sent). To have them sign and pay with you, open the booking: **Sign now on this device**, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: **Approve** in one tap books it the same way. The booking''s history says who booked it and that the renter did not approve it.

Already sent the offer? Tell Claude or the assistant: "Book the offer of CC-10482 now, the renter agreed by phone". Claude''s connector has the tool **Book an offer now**, and **Send an offer** and **Make an offer** take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.

## A request replaced by a newer one
When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: **Replaced by #CC-10483** on the old one and **Replaces #CC-10482** on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.

## Change protection (release 41)

How damage to the car is covered is one control on the booking page: the **Protection** card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.

1. Press **Change protection**. A small window lists the three options: **Own insurance (OPCF 27)**, **Credit card coverage** and **Protection Plan**, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.
2. The rule is the same as on the renter''s page: credit card coverage needs the renter''s card picked from the coverage list, a card that covers this car, and the renter''s confirmation that they pay with it; OPCF 27 needs the renter''s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.
3. Write the reason (required; the renter reads it) and press **Change protection**.

What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.

A renter''s request to leave the Protection Plan shows on the same card with their proof (**Open the proof**). Customer service or an Admin presses **Approve** (the change is made and the coverage confirmed) or **Decline** with a note the renter reads. The task "The renter asks to leave the Protection Plan" opens the booking.

## Change the car before pickup

On a request, an offer or a confirmed booking that is not picked up yet, press **Change the car** at the top of the booking.

1. Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.
2. Say why the car changes, then press **Change the car**.
3. The price comes from the new car''s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.
4. An offer is sent again with the new car: that offer is the renter''s one email.
5. On a confirmed booking, more to pay is left open: the renter sees **Pay the balance** on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, **Booking updated**, with the new car and the money.
6. The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.
7. The booking''s history and the audit log keep who changed it, from which car, to which car and why.

Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use **Swap car** instead. A booking that changed cars shows **Cars on this booking** on Overview: each car with its dates, its days and its share of the rental, and the one deposit for all of them. The rental and each owner''s share are split by those days.

## The accident card of a booking

Every booking from confirmation to the return shows its **Accident card**: the steps after an accident and the coverage this booking uses.

- OPCF 27: the renter''s own insurer and policy number, from the proof they uploaded.
- Credit card coverage: the card and its coverage provider, from their proof.
- Protection Plan: the provider, the policy number and the claims phone from Settings > Program (Tolls and damage), with the renter''s plan reference.

Press **Print the card** for the printable card. The renter has the same card on their booking. It never shows the fleet policy.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Bookings** shows a banner when trips have ended and are not closed; **Close ended trips** lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.

1. Tick one or several, then **Mark them**: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).
2. Choose the deposit: **Deduct the balance owed**, **Deduct the late fee**, or **Release in full**. A card hold that has expired is marked settled at once (released by expiry: no money moves).
3. If no deposit was taken, an Admin fills **Admin: deposit not taken, waive it because** (the same field is in Record a past trip).
4. Nothing is released by itself: the decision waits under **Deposit decisions waiting for an Admin**, and an Admin presses **Release** (or **Release now (tolls window)**).

## Return charges

A late return is charged per started extra day at the booking''s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking''s **Money** tab, each renter line not on a statement yet has **Change amount** (lower) and **Waive**, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has **Mark settled (released by expiry)**.

## Switching a booking to the Protection Plan (release 43)

**Change protection** > **Protection Plan** uses the car''s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.

## The Protection Plan priced from RentalCover (release 35)

The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless **Settings** > **Program** changes it). The request form asks for the quote once the renter''s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.

The plan is offered for a car worth up to $90,000. RentalCover pays up to $50,000 an incident. An exotic car needs a Black Book value or your value. The value used: your override under **Value for the Protection Plan** on the car''s page when set, else the car''s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (**Refresh the AI estimate** asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.

## Extensions at the all-in price a day (release 35)

An extension costs what the renter already pays, averaged per day: the booking''s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.

| Where | What happens |
| --- | --- |
| The renter''s **Extend** page | Each option shows the total and the price a day before paying |
| **Edit** on a confirmed or on-trip booking, made longer | The booking''s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference |
| The next period of a long rental | Keeps the rate of the booked period (the rental a day, per-trip fees scaled) |
| An insurer-billed booking | Priced as before |

The extension is one line on the booking, "Extension: 3 days at $104.19/day (all-in)", HST included. Its HST is the booking''s own share of HST, so invoices and the books never add HST on top. Type a rental charge in **Edit** to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.

## A fixed amount per payment (release 35)

On a weekly, every 2 weeks or monthly plan, an Admin can set **Fixed amount per payment** in **Change the plan**. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).

## A payment plan''s first payment confirms the booking (release 48)

On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.

## Change the car of a booking partly paid (release 48)

A booking waiting for payment that already has a payment can be changed with **Edit** on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking''s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.

> Good to know: Claude''s connector does the same with `change_booking`, and lets a main driver keep a licence from outside Ontario on one booking with `licence_let_go` (your **Let it go**, with the reason). Both show a preview first.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. **Book instantly** (Rewards Gold renters: a complete profile and a verified ID make a renter Gold at once) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip **Asked to book instantly** and the reason on hover: answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner booking ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter''s instant booking away with **Take instant booking away**, on the booking page or on the renter''s page.
- **Any car, any time** (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s confirmed booking for it. The task closes when the request is answered.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Emergency contact, files and rideshare documents (release 35)

The booking shows the renter''s **Emergency contact** when they gave one: call them when the renter cannot be reached. The **Documents** tab of the booking has **Photos and files**: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick **Attach to** to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Offers, coverage, delivery and fuel (releases 35 and 36)

- Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter''s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.
- Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.
- Card coverage is checked against the car: the card, the car''s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.
- Delivery is priced by distance from the company''s address (1571 The Queensway, Unit D, Toronto): a base, the kilometres included and a rate per km, all in Program settings; a car''s own fee stays as an override.
- The fuel line at the return is suggested from the car''s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.
- Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.
- Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.
- A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

On **Close ended trips**, marking a trip returned late and choosing **Deduct the late fee** is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.

## Picked up, deposit pending (release 48)
Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or **Deposit not taken: let the car go owing it** before the full check-in). The booking goes on rent and shows **Deposit pending $X** beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do **Deposit still owed** and an urgent alert, both opening the booking''s Money tab. Taken, waived or the car back: it ends by itself. Program settings, **A car out with the deposit owed: try the saved card each morning, then send the deposit link**, turns the morning tries off. From Claude''s connector: record_handover with `deposit_pending: true` and `deposit_pending_reason`, previewed then confirmed.

## Long-term rentals paid weekly

For a renter who keeps the car week after week and pays each week:

1. Open the booking (confirmed, or the car already out). On the Overview or Money tab, the **Long-term, paid weekly** card: press **Turn on**. If the car has another booking or a block after the return, the card names it: move that first.
2. From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.
3. Each week, when the renter pays cash or e-Transfer, use **Record a payment** for the rental as usual: the amount is the next week''s price, and the return moves 7 days.
4. 48 hours before the return (Program settings, **Long-term weekly rentals: hours before the return**), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.
5. When the renter gives notice, press **End rental on** and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.
6. **Turn off** makes it a normal booking again: the car shows free after the current return.

Claude''s connector does the same: `change_booking` with `changes.rolling_weekly` true or false, and `changes.rolling_end_on` for the last day; `record_payment` records the week.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.
8. **Documents** > **Approve** names what it approves ("Approve the proof of coverage", "Approve all 3: licence front, licence back and selfie"). A booking with one driver reads **No additional drivers** in the checklist, and **Licence and selfie verified** ticks as soon as Documents shows every image approved.
9. Every tip, who got what and CarmaCars'' share: **Money** > **Tips**.

## Possible wrong person at pickup

At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.

1. A mismatch raises an urgent To do, **Possible wrong person at pickup**, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.
2. Open **Review the licence** on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press **View** on each to compare them side by side.
3. Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.
4. On a rental covered by the renter''s credit card, a card that is not in the renter''s own name is also raised as **Coverage problem at pickup**.

> Good to know: The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.

## Check e-Transfer (release 49)

Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses **Renter sent an e-Transfer** on the booking''s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, **Confirm received** records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and **Not received** sends it back to the rep with the reason. **See the screenshot** opens the booking''s Money tab. The connector''s etransfer_check does the same, previewed then confirmed.

## Sample-car requests and renter notes (release 50)

1. A request for a sample car (an example car on the site, not a real one) is in **Requests and offers** with the other requests, marked **Sample car: not a real car**, with up to three real cars free for the dates, the same class first. Press a car or **Send an offer** to offer it with the renter''s dates; **Open the enquiry** opens the lead, where an outcome takes it off the queue.
2. Renters add notes to an open request from their account. The latest shows on the request''s row; every note is on the booking under The request as sent, as **Notes added**. You get an alert for each one.
3. **Who referred you?** on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking''s history says who the renter named.
4. **Give to** on an extension and **Reassign** list every salesperson, field staff with Sales included.
5. An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use **Give to** to give one to a salesperson.

## No card processor: confirm pay later, or a car already out

While card payments are off (Settings: **Card payments**), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (**Invoices: how to pay CarmaCars**), and no card button.

- **Confirm, pay later** (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.
- **Car already out: record the pickup** (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter''s incident card works at once.
- Set the coverage as usual on the booking (**Protection**): with **Own insurance (OPCF 27)** the renter is asked to upload the policy and the OPCF 27.
- A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet''s To do asks to record the handover and the return, or a no-show.
', 'Requests, offers and bookings', 'See what is out, coming back and owed now; send an offer with or without a request, change it in place, take payments by part, run a booking.',
  'A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.

## Bookings now: what is out, coming back and owed

Open **Bookings**. It opens on **Now**, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.

1. The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.
2. **Out now**: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with **Call** and **Text**, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.
3. A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with **Out (pickup not recorded)**. The car most likely left. Press **Mark picked up**: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter''s signature (or an Admin''s reason), the agreement''s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.
4. **Coming back**: overdue, today and tomorrow, by the time each is due.
5. **Going out**: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).
6. **Money due**: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).
7. **Free now**: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners'' cars are counted apart.

> Good to know: Placeholder bookings never show on Now.

### Payment plans

A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the **Payment plan** card on Overview or Money, and press **Change the plan**. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows **Insurer billed** and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.

## All bookings

The **All bookings** tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). **Out now** shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with **Call** and **Text**, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.

## The request queue

Open **Bookings** > **Requests and offers**. The oldest waiting request is at the top.

1. The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.
2. One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with **Call** and **Text**, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: **Turn into offer**, **Follow up** or **Open**. **Decline** sits beside **Turn into offer**.
3. Waiting shows how long the renter has waited ("12 min", "3 h", "2 days"); red means past the first reply target (5 minutes, set in Program settings). **Promise** counts down the 2 hours the site promises the renter.
4. Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; **Active** always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing > Leads > Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.

![](/guides/img/admin-02-requests-desktop-6521282d.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/requests; pins: 1 38.9 29.9, 2 22.2 43.3")

> Good to know: A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless "Email the renter when their request expires that way" is on in Program settings.

## Answer a request with an offer

1. **Turn into offer** opens the Review and offer tab. Anything to look at first is at the top: no Ontario main driver, a price line that sending would change, and other open requests or offers for the same renter or car and dates (an Admin can **Decline** a request there). The tab shows the request as the renter sent it. The offer is already filled in from the request and the rate sheet: the price is on the right.
2. Nothing to change? Go to the message. To change the car, the dates, the rate type, the places, the rates and fees, the deposit or extras, open Change the car, dates, price or extras (only if needed). A place changed away from a delivery or a collection takes its fee box and its fee with it.
3. The price on the right updates as you change things. Above the button, one line says what the renter gets: the car, the dates, the total due at booking, and whether the car is free.
4. Add a message, then press **Send the offer**, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options, inside the change section.

![](/guides/img/admin-03-booking-review-desktop-353f3707.jpg "desktop; size: 1200 1550; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 1 5.0 6.5, 2 7.5 45.8, 3 74.2 42.6, 4 76.7 98.1")

5. Changed fields but not ready to send? Press **Save without sending**. The panel "The offer as the renter sees it" shows the result.
6. Can''t do it? Press **Decline** and fill in Reason and any alternative.
7. Need an answer first? Press **Ask the renter** to send a question.

![](/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg "desktop; size: 500 80; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 6 41.2 52.5, 7 18.0 52.5")

Opening a request takes it for you: everyone else sees "Being answered by" your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press **Take over** to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.

## Send an offer without a request

Press **Send an offer** at the top of Bookings, or **Send an offer without a request** on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.

The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press **See every line**). What most offers never need is under each step''s **More options**, which stays open while something in it is used.

1. **Who is renting and when**: find the renter by name, phone or email, or press **Not on file? Add a new customer** (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.
2. **Which car**: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.
3. **Where they pick up and return**: at our location, we deliver or collect (the address and distance), an airport or the owner''s location. The fee each one makes shows under it, Automatic or Set by hand.
4. **How damage is covered**: the renter''s own insurance, a credit card or the Protection Plan. Its price can be changed in the Fees table under The price.
5. **Extras**: add-ons, when the car has any.
6. **The price**: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and **Fees**: one table, every fee in the order a lower price cuts it (young driver, Protection Plan, then the rest). Type a new amount in its box to set it by hand; **Reset to automatic** undoes it. Below: how it is paid (card online and a card hold unless you change it under More options).
7. **Send it**: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner''s view, who found the client (an Admin) and the internal note. Above the button, **Ready to send** or **Missing:** with what is left; press Send and each missing field says what it needs. Press **Send the offer to** the renter, or **Save without sending** to keep it as a request for later. **The offer as the renter sees it** is under the price.

> Good to know: Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.

> Good to know: It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No "request received" email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.

## Change an offer that is out

The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open **More actions** on the booking and press **Edit the offer**.

1. Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.
2. Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.
3. Press **Send the update**: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press **Save without sending** and tell them yourself. After you save, the screen shows the offer as saved.
4. A confirmed booking is changed with **Change the booking** (Propose a change, below).

> Tip: No need to withdraw first. **Withdraw the offer** is only for taking it back for good; **Send again, later expiry** gives the renter more time, and **Renter approved by phone** records a yes given on a call.

## Edit a booking that has started

On a confirmed, on-trip or returned booking (an Admin: a closed one too), press **Edit** at the top of the booking, or **Extend** for a new return only.

1. Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking''s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.
2. Type why, if you like, and tick **Email the renter what changed**, or leave it off for a silent correction. Press **Show the effect**: the dates, rental, total and deposit before and after show, nothing saved yet. Then press **Save the changes**.
3. What is open now shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, **Charge** the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.

> Good to know: Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking''s history. A closed booking''s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.

In the form, type the **Daily rate** and the rental charge follows (the days of the booking times the rate); type one of the two, not both. A car that is not in the fleet is typed in under the car list with **The car is not in our fleet: add it**; it is not on our insurance until an Admin confirms it.

## Restore a version of a confirmed booking

Once a confirmed booking has been changed, Overview, in the folded **Edit the booking** section, shows **Versions of this booking**: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.

1. Find the version to go back to (its dates, days, car, rental charge and total are listed) and press **Restore this version**.
2. The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.
3. Type why, tick **Tell the renter what changed** if they should know, and press **Restore version** with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.
4. It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.

> Good to know: The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.

## Fees, a forgotten fee and the balance

On the booking''s Money tab, Fees lists each fee. Press **Change or add a fee**.

1. Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.
2. Press **Save the fees**. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.
3. The renter is emailed what changed, unless you turn off Tell the renter by email. A dearer fee is a balance with a Pay button on their booking; a lower one is a credit that waits in Finance for approval. While an offer is out, its next version goes to them instead. On a returned, cancelled or expired booking, **Charge with an invoice** bills a fee on an invoice of its own with its pay link; the renter also finds it on Your trips.

> Good to know: Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on. To remove a fee, type 0 and the reason: an Admin removes a charge of its own or the short-notice upcharge even on a confirmed or on-trip booking.

> Good to know: Changing the amount of a line on the Money tab changes the booking''s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with **Change the total**: the difference goes on the rental charge.

## A renter with only a debit or prepaid card

A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.

1. On the booking''s Money tab, press **Allow debit and prepaid cards for this booking** and type the reason. Who and when are kept, and the change is in the booking''s history.
2. The booking''s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.
3. **Require a credit card again** turns it off.

The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, **Card types accepted**, can open debit and prepaid cards to every booking.

## Correct a renter''s details

On the renter''s page (People, Renters) or on any of their bookings, **Edit renter**.

1. Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.
2. A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick **Email the renter a link to set a password** to send one there. Unsigned agreements and offers go to the new address.
3. Press **Save the renter**. An email that another renter has is refused with their name; the same phone is a warning.
4. The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. **Merge into this record** moves the other record''s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.

## The Money tab: Rental charges and Security deposit

The booking''s Money tab opens on a strip with the three numbers that matter: **Rental due**, **Deposit** (one word: Not collected, Held, Charged, Released or Partly kept) and **Total paid**. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.

**Rental charges**: each line of the price and the total, Paid, then Balance due.

1. The one main button, Collect (the amount) rental: choose how. **The card on file** charges it now (Finance or an Admin); **A payment link by text** or **A payment link by email** sends the renter the secure card form; **On this device: hand it to the renter** opens it for the renter to type; **Cash, e-Transfer or another way (record it)** records money received (an e-Transfer, cheque or transfer needs its reference). An e-Transfer sent to CarmaCars records itself: the bank''s email is matched to its booking within minutes and split between the rental and the deposit. Do not record it by hand; the site refuses the same e-Transfer twice. When the booking is not certain, you get one To do with the best guess. For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer''s part and money already received another way are left out). The renter gets a receipt; **Print** prints one to hand over.
2. **A later charge** (before the return): on the card on file, by a link, on this device, or recorded. Choose the **Reason** from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter''s receipt shows the reason.
3. A renter''s card is saved by itself when they pay by card. The fees (**Change or add a fee**), failed card payments (**Paid another way**), payments received another way and **Refund** sit in this panel too. The history lists rental payments only.
4. An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press **Confirm the booking**).

**Security deposit**: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.

1. Not collected: the one main button, Collect (the amount) deposit. **Hold on the card on file** places the hold now (Finance or an Admin); **A deposit hold link by text** or **A deposit hold link by email**, or **A hold on this device: hand it to the renter**; **Charge the card on file as the deposit** only when no hold can be placed; **Cash or e-Transfer (record it)**. The rental balance is not touched.
2. Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says **Deposit link texted** and when it was opened. No mobile number, or the text not sent: a task **Deposit link not sent**. **Settings**, then Site settings, Deposit link by text: on or off, and the hours.
3. Held, while the car is out: **Release** (an Admin, with the reason), **Keep part (damage/fees)** with the amount and the reason from the list, or **Re-authorize the hold** on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert **Deposit hold not re-authorized**.
4. **Hold expired**: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and **Charge the card on file instead** opens the later charge with the amount and the reason filled in.
4. After the return: **Settle the deposit** (below).
5. **Waive the deposit** (an Admin, before it is taken), **Change the debit deposit** (any amount of 0 or more, with a reason; 0 waives it, empty means the standard multiple), and **Allow debit and prepaid cards for this booking** sit in this panel. The history lists deposit payments only. **Change the deposit amount** on a deposit held on a card places the new hold first and releases the old one after it. If the card refuses, nothing changes.
6. A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press **Returned** with the reference or receipt number.

> Good to know: Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.

## Settle the deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: **Keep the whole deposit (damage)** turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. **Bill damage** adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## A booking

Open **Bookings** > **Bookings**, then a booking number. Or type the number in the search box.

1. Tabs: Overview, Money, Changes, History, and Drivers and documents.
2. At the top, one summary: the dates and places, the car, the renter, the days, the total and who pays. Overview shows it once; the price lines are folded (the Money tab has the payments). Edit the booking (with its versions), Renter details, the Billing schedule and the request with its offers are folded sections: open the one you need.
3. Open tasks for this booking show only when there are some. The Protection card says how damage to the car is covered: **Change protection** shows the three options side by side, each with its price change and the new total. Pick one, add what it needs and the reason, then press the Switch to button.
4. Top right: **Email the renter** and **More actions**, the menu with **Edit the offer**, **Stop blocking the calendar**, **Cancel for the renter**, **Cancel by CarmaCars** and the rest.
5. Under the booking number: **Next step**, what happens next and who does it, with one button for that step (for example **Send the offer**, **Sign on this device** or **Check in the car**); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.

![](/guides/img/admin-04-booking-desktop-b56b668a.jpg "desktop; size: 1440 960; address: carmacars.ca/admin/bookings/CC-10065; pins: 2 50.0 46.6, 4 85.4 14.5, 5 22.9 26.8")

## Check a car out or in

From the booking, with your phone or a tablet: the same checklist field staff use.

1. A confirmed booking shows **Check in (pickup)** under Check-in, check-out and signing; a booking on rent shows **Check out (return)**. Today lists the check-ins and check-outs due, each with **Check in** or **Check out**.
2. The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.
3. Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.
4. A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press **See the photo report**.

> Tip: Fleet, Sales and Customer service check cars out and in the same way from their own booking page.

## The photo report, late returns and the return charges

Under Check-in, check-out and signing, press **Photo report**.

1. The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.
2. At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see "A late return is a choice"). The fuel is a suggested line: the car''s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.
3. Not charging one? Press **Waive** beside it and give the reason: it stays waived if the charges are worked out again.
4. The time was wrong? Press **Correct the check-out time** (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times. The odometer or fuel is missing or wrong? Press **Correct the readings**, type what the dashboard photo shows and where it comes from. The km and fuel are worked out again and billed by themselves a day after the return.
5. The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.

### The renter says the car is back

Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap **I''ve returned the car** link, and the renter''s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows **Returned, waiting for confirmation**, and Fleet gets an urgent To do: "The renter says the car is back".

1. Open the booking. The card **The renter says the car is back** shows what the renter gave, marked renter-provided, with their photos.
2. Check the car: the return place, the tracker, the photos.
3. Press **Confirm** to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter''s photos join the check-out report.
4. Or press **Deny** and say why. The renter gets your reason by email and text, and the overdue notices start again.

Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.

## Signatures on the spot, or by link

The renter or an additional driver signs the rental agreement on your device, or on their own phone.

1. While a signature is missing, the booking shows **Sign now on this device**, **Email the signing link** and **Text the signing link**.
2. No agreement made yet (the renter has not saved their details at home)? **Sign now on this device** still shows: press **Prepare the agreement to sign now** and it is made on the spot.
3. **Sign now on this device**: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press **Hand the device to** and their name.
4. They read both agreements (CarmaCars'' and Blind Spot''s), tick the statements and sign. Then **Back to the staff view** for the next signer.
5. The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy''s signature record page.

## Rental agreements: every version, every field

The booking''s Rental agreements card: the current version of CarmaCars'' and Blind Spot''s agreements, every earlier one, and what is still blank.

1. Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.
2. A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows "Agreement v3 waiting for signature". A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.
3. Check-in makes the "as picked up" copy (time out, km out, fuel out, the car''s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.
4. **Every version** lists each one with what changed and both PDFs. **Resend the signing links**, or press the button with their first name beside it to have them sign on your phone or tablet.
5. The card lists what the agreements still print blank (a licence expiry, the insurer''s policy number, the insured vehicle, a VIN). Type the values and press **Save the missing fields**: the agreements follow.
6. Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press **Override**; the reason is in the booking''s history.
7. **Make the agreements again** checks both against the booking at once (they also follow every change by themselves).
8. **Edit the wording** (Admin only) changes CarmaCars'' agreement text for this booking: press **Change** beside a clause, edit its text, say why and press **Save the wording**; **Add** writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot''s form (the insurer''s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and **Every version** shows each clause before and after.

## Signing that holds up in a dispute

Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner''s link, the partner, investment and staff agreements.

1. The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press **Verify by code (optional)**, and Program settings, E-signing, **ask for a one-time code** makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.
2. They say they read the documents, initial the key terms (each initials box is saved with **Save initials**; **Clear** takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.
3. Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement''s three confirmations, Form C''s acknowledgments, Schedule C, the staff agreement''s confidentiality), two consents and the drawn signature. Form C''s witness still types their name beside the owner.
4. Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at `carmacars.ca/verify`.
5. Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: **Settings** > **Program**, Esign typed fallback.

## Card disputes: the evidence pack

Everything that proves the rental, in one PDF for the card dispute.

1. When a card payment is disputed, the evidence pack is built by itself from the card dispute notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks when the processor gives them. To do gets an urgent task.
2. Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider''s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.
3. The cover letter is written for the dispute''s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.
4. Photos are made smaller to fit 4.5 MB, never left out.
5. Open the booking: the Rental agreements card shows the pack. Press **Download** to check it, then press **Send to Airwallex** on the Dispute evidence pack before the evidence date: the renter''s licence and selfie, the condition report photos and the rental facts go to Airwallex on the dispute itself, and the pack is marked submitted. For a pack that goes elsewhere (a bank, an insurer, small claims), send the PDF there and press **Mark submitted**. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.
6. **Build the dispute evidence pack** makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds **Dispute pack: e-Transfer or cash renter**, **Pack for insurer billing** or **Small claims court bundle** (download it).
7. To set the deadline: on the Rental agreements card open **Dispute evidence pack**, choose the **Evidence deadline** and press **Prepare the pack**. The checklist shows what it holds: the renter''s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.
8. Another person''s ID (the renter''s partner, a second driver): type **Whose ID** (for example "Partner: full name"), choose the **Photo of the ID** (JPEG or PNG) and press **Add the ID**. It is kept with the booking and the pack is built again with it, beside the renter''s licence and selfie.
9. **Download the pack** to check it, then press **Send to Airwallex** before the deadline (or send it where it goes and press **Mark submitted**). Only an Admin sends or marks it.

## Evidence for every fee

Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:

| Fee | Evidence |
| --- | --- |
| Late return | The return time, the Tracker location at the return, the late notices sent |
| Kilometres, fuel | The readings at pickup and return, and the pickup and return photos |
| Toll | The 407 statement line, and the Tracker route |
| Ticket | The ticket notice PDF |
| Speeding | The Tracker speed readings and map |
| Smoking, cleaning | The guided photos (3 or more) and a written description |
| Damage | The close-ups at the return, compared with the pickup photos |
| Non-return, improper return, theft | The Tracker, the notices, the tow, impound, police or repossession receipts |
| Tires and roadside | The provider''s invoice and photos |
| Add-ons, young driver, delivery | The booking record and the signed clause |

1. A fee whose evidence is missing shows **Needs evidence: not charged yet** on the booking''s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled "Field:"), Fleet or Finance with exactly what to capture.
2. Press **Attach evidence** on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.
3. Until it is complete the fee stays off the renter''s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.
4. An Admin may press **Charge without evidence** with the reason; it is kept on the line, in the booking''s history and in a dispute pack.
5. It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.

## Return charges

On the Money tab, **Add a return charge** (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars'' revenue, not the owner''s:

- Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.
- Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.
- Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.
- Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter''s. "Roadside assistance included" on the site stays true: the line is included, the service costs are the renter''s.

A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.

## The licence before an offer is accepted

Front, back and a selfie, from the request on.

1. After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.
2. The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.
3. Review the images as usual with **Review documents**: the card Renter documents is on Review and offer too.
4. The switch is in **Settings** > **Program**, Booking requests and offers: Booking licence required (on), with the selfie (on).

## The licence reader

Every licence photo is read on upload: the back''s barcode first, else the vision model.

1. The renter''s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.
2. **Review documents** shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver''s Ontario licence. Staff still approve.
3. **Settings** > **Program**, Driver''s licence reader: **Approve automatically when every check passes** (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.
4. **Primary driver must hold an Ontario licence** (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs "Primary driver: Ontario licence needed" and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, **Let it go (staff) or undo (Admin)**: undo puts the first main driver back; let it go needs a reason.

> Tip: What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.

## Renter documents: licence and proof of coverage

A renter''s licence photos, selfie and proof of coverage (OPCF 27 or a credit card''s rental coverage) are checked before the handover. You check them yourself; no task is needed.

1. A booking with documents waiting is a line on To do: "Check ''s documents for booking ", marked Now when the pickup is within two days. Press **Review documents**.
2. The pop-up shows each driver''s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.
3. What to check is written once at the top. One wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**: they are asked for a new one.
4. Then press **Approve all**: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under **Other documents**. Anything the system refuses is named with the reason.
5. The same pop-up is on the booking: the card Renter documents (**Review documents**) on Overview and on Drivers and documents.
6. A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has **View**: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads **Removed on** and the date, with nothing to open. Owners never see these documents.

> Good to know: The site checks each licence by itself: the photos, the name, the date of birth, the expiry, the class and the province. It asks the renter for what is missing, and the person at the handover compares the face. You get a To do, "allow this licence or not?", only when the renter was asked and the licence still may not drive within a day of the pickup, or when the face does not match.

> Tip: Each opening of a renter''s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says "checked in person". Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer''s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.

## Payments by day

**Money** > **Payments**, the **By day** tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.

1. Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press **Show**.
2. Totals by method and for each day; cards read as the card and its last four digits, never a code.
3. The cash drawer: expected (cash in less cash given back) against the count Finance records with **Record the count**; a difference shows over or short.
4. Refunds waiting: every refund asked for anywhere with the policy maths. **Approve** or **Decline** with the reason in the row, then **Issue the refund**.
5. **Export CSV** for the bookkeeper.

## Propose a change to a confirmed booking

The renter gets an email and answers on their booking. The calendar moves only when they accept.

1. Open the booking''s Changes tab. Under Propose a change, set the new pickup, return or car.
2. Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.
3. Write the Reason, for the renter. They read it.
4. Press **Preview the price**, then **Send to the renter**.

![](/guides/img/admin-05-booking-changes-desktop-97008b21.jpg "desktop; size: 1200 520; address: carmacars.ca/admin/bookings/CC-10065?tab=changes; pins: 1 17.5 33.7, 2 9.2 50.0, 3 38.3 71.2, 4 12.9 91.9")

## Who a booking is credited to

Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.

1. A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.
2. To give it to someone else, press **Reassign**, choose who (or Nobody), say whether they sourced the client and write the reason. The booking''s history and the audit log keep it, and the deal stays in the same week and month.
3. Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.
4. Someone said they sourced a website request? The credit line shows the claim: press **Credit them** or **Not theirs**, with a reason.
5. A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press **Mark reviewed** once you have looked at it.

> Good to know: A request keeps the lead-time adjustment of the moment it came in ("Short-notice pricing +10%" or "Booked ahead −5%"), through the offer and the payment. To change it, open the booking''s review screen, **More options**, **Lead-time pricing (%)**: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.

> Good to know: The rental never goes below the car''s minimum daily rate or above its maximum (its price limits, set by the owner or on the car''s Rates tab), whatever the discount, promo code or lead-time pricing: a line "Minimum daily rate for this car" or "Maximum daily rate for this car" brings it back. Only an Admin allows a price outside them: **More options**, **Allow a price outside the car''s price limits (Admin only)**, with the reason.

> Tip: The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.

## Review requests

Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.

| Message | When |
| --- | --- |
| Mid-trip check | Rentals of 2 days or more, 24 hours after the pickup: "How is the car? Reply or call if anything is off." No review ask. |
| Review request | 1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google. |
| Reminder | 24 hours after the request. |
| Final follow-up | 7 days after the request. Nothing more after it. |

1. The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.
2. **Ask for a review** sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.
3. On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press **Send anyway** to send it now.
4. **Mark reviewed** stops the messages when the renter tells you they already reviewed.

The messages also stop by themselves when the renter presses "I already left a review", leaves a review on the site, unsubscribes, or a Google review is matched to them. **Bookings** > **Reviews** has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.

> Tip: The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees "Something wasn''t right? Tell us directly".

## What the owner sees, and owner deductions

Each booking on an owner''s or partner''s car shows the card What the owner sees at the top of its page.

1. **Hide from the owner** keeps the booking''s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.
2. **Show to the owner** shows it now. Approving the statement shows every hidden booking on it by itself.
3. Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder''s or the owner''s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.
4. Add a rental and Send an offer have What the owner sees. It starts from Settings > Program, Owners and fleet: Owners see a booking''s revenue (right away by default).
5. On the Money tab, Owner deductions on this booking: **Add a booking expense** (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.
6. **Set the Revenue Share for this booking** applies within the car''s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. **Back to the car''s terms** undoes it.
7. Add a rental has the same under The car''s owner.

> Good to know: The owner''s statement carries each booking that counts toward the owner''s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with "Counts toward the owner''s revenue" off. The booking page says when a booking is not part of the owner''s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.

## Email the renter or the adjuster

Press **Email the renter** at the top of a booking, or open its **Messages & history** section.

1. Write a **Subject** and a **Message**, or pick a **Quick reply** to start from (Settings > Quick replies keeps them).
2. Press **Email the renter**. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.
3. On a booking an insurer pays, choose **From**: CarmaCars, or Blind Spot Car Rental (insurance). **Email the adjuster** writes to the adjuster''s email on the booking (Insurance claim), always from Blind Spot Car Rental.

The **Messages & history** section is the booking''s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.

> Good to know: Emails go out through the same daily limit as every email (the line under the form shows today''s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from **People** > **Renters**, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.

### Record the pickup or the return now (details later)
When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking''s **Check-in, check-out and signing** card has **Record the pickup now (details later)** on a confirmed booking and **Record the return now (details later)** while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task **Add the photos and readings for CC-...**. A car overdue or due back today also has **Returned**: on the To do list (Check-ins and check-outs today), on Bookings > Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter''s signature on the check-in report an Admin''s reason too. Later, **Add the check-in (or check-out) photos and readings** opens the usual checklist (photos, readings, your signature): the task closes when it is saved.

The Agreement card says **Waiting for the renter''s details** when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.

### Find a booking
**Bookings** has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter''s or a driver''s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.

### Record a card payment taken outside the site
A card taken in the Airwallex dashboard, outside the site, is recorded on the booking''s **Money** tab with **Record card payment**.

1. Choose what it paid: **Rental and fees**, **Rental**, **Fees**, **Later charges** or **Deposit hold**, and where it was taken.
2. Type the **Last 4 digits** and the amount. An Airwallex payment id (int_..., from the payment in the Airwallex dashboard) is optional for a payment: press **Look up** and the amount and last 4 digits are checked against Airwallex.
3. Press **Record it**. A payment confirms a booking waiting for payment, as any payment does.

> Good to know: A deposit hold needs its Airwallex payment id, so it can be captured or released from **Settle the deposit**. It is recorded as held, with the usual release reminders. A deposit hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.

### Link a payment taken outside the platform
A charge or a card deposit taken in the Airwallex dashboard or through an Airwallex payment link is linked to its booking by an Admin, on the booking''s **Money** tab: **Link a payment taken outside the platform**, in the rental panel or the deposit panel.

1. Paste the Airwallex payment id (int_..., from the payment in the Airwallex dashboard). **Look up** shows what Airwallex says: the amount, paid or a hold, and the card.
2. Press **Link as a rental payment** or **Link as the deposit**.

> Good to know: It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured.

### Credit card coverage: the same card
When the renter''s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box **This is the same card**. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press **Allow another card** and give the reason (an Admin).

## Booked as soon as the renter accepts (release 28)

A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car''s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: **Booked, payment due** and **Pickup not recorded**. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.

- **Booked, payment due** To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.
- Record the pickup To do: a pickup time that passed with nothing recorded, as before.

When you send an offer, **The offer as the renter sees it** sits right under **Send the offer**: check it before you press it.

## Changes after signing: an amended agreement, no new signature

The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked **Amended** with the date, carrying the renter''s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).

## Check-in and check-out on one screen

On the booking page, **Check in (pickup)** and **Check out (return)** are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) are shown as a plain list to guide you: nothing to tick. Nothing is required but the time; the renter''s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.

## Type into the Blind Spot agreement

On the **Rental agreements** card, **Type into the Blind Spot agreement** shows each box as the form prints it. Change a value and **Save the corrections**: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. **Preview the filled form** opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&LDW and PAP/PEC. A box you typed shows the **Original** the form printed, and **Edit log** lists every change with who made it and when. Typed charges do not change the totals: change the booking''s fees to change what is billed.

## Reopen an expired offer (release 28)

An expired offer reopens in one click: **Reopen offer** on the booking or on the **Expired** filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press **Ask to reopen this offer**: you get the To do "Renter wants expired offer reopened" and an alert, as for a new request.

An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say **Pickup time has passed: update it** and do not send until you move the pickup.

## One booking page, six sections (release 31)

A booking has six sections: **Overview** (the next step; the review and offer while it is being arranged), **Money**, **Drivers & documents** (with the agreement), **Car & handovers** (the check-in and check-out, the photo report, signing on this device, what the owner sees), **Messages & history** (with the review request) and **Claims & extras** (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.

Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have **Claims & extras**; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.

Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. **Clear** removes every filter; the last one you used comes back next time on this device.

## Charge the renter after the return

Once the car is back, the Money tab has one action for everything owed after the trip: **Charge the renter**.

1. Press **Charge the renter**.
2. Choose the **Reason** from the list and add a note if it helps (Other needs its note). Enter the **Amount**.
3. Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.
4. Press **Charge $...**. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.

**Release** stays its own button. The renter''s receipt shows the reason.

## A deposit charged to a debit or prepaid card

When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the **Card processing fee for a debit deposit** (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab''s history and the receipt show it; the deposit refund returns the deposit only.

## What the renter sees still to do

While a booking waits to be signed and paid, the Next step quotes the renter''s own Sign and pay card, for example: The renter sees: "Two steps left: sign the rental agreement, then pay $...". Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.

## Override a pickup or a return that must go ahead (release 33)
Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show **What stops the pickup now** (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement''s claim details, the tracker; at a return, an odometer lower than at pickup.

1. Press **Override and record the pickup** (or the return).
2. Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.
3. Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking''s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.

When staff (Fleet, customer service, Sales, field staff) need it, they press **Ask an Admin to override the pickup** (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press **Approve** (one tap) and it is recorded with the time they entered, or **Decline** with a note. The request also shows on the booking page, with Approve and Decline.

## Record a past trip (release 33)
A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press **Record a past trip**. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in **Returned**, the late return charges follow the actual return time, and the deposit can be settled. The car''s status today is left as it is, and the renter is not sent a "your rental started" email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.

## Book it now: an offer that is a booking at once (release 33)
When you send an offer (answering a request, or **Send an offer** without one), tick **Book it now (no renter approval)** above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the **Sign and pay** page to sign and pay (the "approve your offer" email is not sent). To have them sign and pay with you, open the booking: **Sign now on this device**, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: **Approve** in one tap books it the same way. The booking''s history says who booked it and that the renter did not approve it.

Already sent the offer? Tell Claude or the assistant: "Book the offer of CC-10482 now, the renter agreed by phone". Claude''s connector has the tool **Book an offer now**, and **Send an offer** and **Make an offer** take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.

## A request replaced by a newer one
When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: **Replaced by #CC-10483** on the old one and **Replaces #CC-10482** on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.

## Change protection (release 41)

How damage to the car is covered is one control on the booking page: the **Protection** card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.

1. Press **Change protection**. A small window lists the three options: **Own insurance (OPCF 27)**, **Credit card coverage** and **Protection Plan**, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.
2. The rule is the same as on the renter''s page: credit card coverage needs the renter''s card picked from the coverage list, a card that covers this car, and the renter''s confirmation that they pay with it; OPCF 27 needs the renter''s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.
3. Write the reason (required; the renter reads it) and press **Change protection**.

What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.

A renter''s request to leave the Protection Plan shows on the same card with their proof (**Open the proof**). Customer service or an Admin presses **Approve** (the change is made and the coverage confirmed) or **Decline** with a note the renter reads. The task "The renter asks to leave the Protection Plan" opens the booking.

## Change the car before pickup

On a request, an offer or a confirmed booking that is not picked up yet, press **Change the car** at the top of the booking.

1. Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.
2. Say why the car changes, then press **Change the car**.
3. The price comes from the new car''s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.
4. An offer is sent again with the new car: that offer is the renter''s one email.
5. On a confirmed booking, more to pay is left open: the renter sees **Pay the balance** on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, **Booking updated**, with the new car and the money.
6. The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.
7. The booking''s history and the audit log keep who changed it, from which car, to which car and why.

Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use **Swap car** instead. A booking that changed cars shows **Cars on this booking** on Overview: each car with its dates, its days and its share of the rental, and the one deposit for all of them. The rental and each owner''s share are split by those days.

## The accident card of a booking

Every booking from confirmation to the return shows its **Accident card**: the steps after an accident and the coverage this booking uses.

- OPCF 27: the renter''s own insurer and policy number, from the proof they uploaded.
- Credit card coverage: the card and its coverage provider, from their proof.
- Protection Plan: the provider, the policy number and the claims phone from Settings > Program (Tolls and damage), with the renter''s plan reference.

Press **Print the card** for the printable card. The renter has the same card on their booking. It never shows the fleet policy.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Bookings** shows a banner when trips have ended and are not closed; **Close ended trips** lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.

1. Tick one or several, then **Mark them**: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).
2. Choose the deposit: **Deduct the balance owed**, **Deduct the late fee**, or **Release in full**. A card hold that has expired is marked settled at once (released by expiry: no money moves).
3. If no deposit was taken, an Admin fills **Admin: deposit not taken, waive it because** (the same field is in Record a past trip).
4. Nothing is released by itself: the decision waits under **Deposit decisions waiting for an Admin**, and an Admin presses **Release** (or **Release now (tolls window)**).

## Return charges

A late return is charged per started extra day at the booking''s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking''s **Money** tab, each renter line not on a statement yet has **Change amount** (lower) and **Waive**, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has **Mark settled (released by expiry)**.

## Switching a booking to the Protection Plan (release 43)

**Change protection** > **Protection Plan** uses the car''s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.

## The Protection Plan priced from RentalCover (release 35)

The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless **Settings** > **Program** changes it). The request form asks for the quote once the renter''s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.

The plan is offered for a car worth up to $90,000. RentalCover pays up to $50,000 an incident. An exotic car needs a Black Book value or your value. The value used: your override under **Value for the Protection Plan** on the car''s page when set, else the car''s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (**Refresh the AI estimate** asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.

## Extensions at the all-in price a day (release 35)

An extension costs what the renter already pays, averaged per day: the booking''s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.

| Where | What happens |
| --- | --- |
| The renter''s **Extend** page | Each option shows the total and the price a day before paying |
| **Edit** on a confirmed or on-trip booking, made longer | The booking''s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference |
| The next period of a long rental | Keeps the rate of the booked period (the rental a day, per-trip fees scaled) |
| An insurer-billed booking | Priced as before |

The extension is one line on the booking, "Extension: 3 days at $104.19/day (all-in)", HST included. Its HST is the booking''s own share of HST, so invoices and the books never add HST on top. Type a rental charge in **Edit** to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.

## A fixed amount per payment (release 35)

On a weekly, every 2 weeks or monthly plan, an Admin can set **Fixed amount per payment** in **Change the plan**. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).

## A payment plan''s first payment confirms the booking (release 48)

On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.

## Change the car of a booking partly paid (release 48)

A booking waiting for payment that already has a payment can be changed with **Edit** on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking''s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.

> Good to know: Claude''s connector does the same with `change_booking`, and lets a main driver keep a licence from outside Ontario on one booking with `licence_let_go` (your **Let it go**, with the reason). Both show a preview first.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. **Book instantly** (Rewards Gold renters: a complete profile and a verified ID make a renter Gold at once) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip **Asked to book instantly** and the reason on hover: answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner booking ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter''s instant booking away with **Take instant booking away**, on the booking page or on the renter''s page.
- **Any car, any time** (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s confirmed booking for it. The task closes when the request is answered.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Emergency contact, files and rideshare documents (release 35)

The booking shows the renter''s **Emergency contact** when they gave one: call them when the renter cannot be reached. The **Documents** tab of the booking has **Photos and files**: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick **Attach to** to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Offers, coverage, delivery and fuel (releases 35 and 36)

- Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter''s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.
- Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.
- Card coverage is checked against the car: the card, the car''s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.
- Delivery is priced by distance from the company''s address (1571 The Queensway, Unit D, Toronto): a base, the kilometres included and a rate per km, all in Program settings; a car''s own fee stays as an override.
- The fuel line at the return is suggested from the car''s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.
- Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.
- Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.
- A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

On **Close ended trips**, marking a trip returned late and choosing **Deduct the late fee** is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.

## Picked up, deposit pending (release 48)
Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or **Deposit not taken: let the car go owing it** before the full check-in). The booking goes on rent and shows **Deposit pending $X** beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do **Deposit still owed** and an urgent alert, both opening the booking''s Money tab. Taken, waived or the car back: it ends by itself. Program settings, **A car out with the deposit owed: try the saved card each morning, then send the deposit link**, turns the morning tries off. From Claude''s connector: record_handover with `deposit_pending: true` and `deposit_pending_reason`, previewed then confirmed.

## Long-term rentals paid weekly

For a renter who keeps the car week after week and pays each week:

1. Open the booking (confirmed, or the car already out). On the Overview or Money tab, the **Long-term, paid weekly** card: press **Turn on**. If the car has another booking or a block after the return, the card names it: move that first.
2. From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.
3. Each week, when the renter pays cash or e-Transfer, use **Record a payment** for the rental as usual: the amount is the next week''s price, and the return moves 7 days.
4. 48 hours before the return (Program settings, **Long-term weekly rentals: hours before the return**), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.
5. When the renter gives notice, press **End rental on** and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.
6. **Turn off** makes it a normal booking again: the car shows free after the current return.

Claude''s connector does the same: `change_booking` with `changes.rolling_weekly` true or false, and `changes.rolling_end_on` for the last day; `record_payment` records the week.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.
8. **Documents** > **Approve** names what it approves ("Approve the proof of coverage", "Approve all 3: licence front, licence back and selfie"). A booking with one driver reads **No additional drivers** in the checklist, and **Licence and selfie verified** ticks as soon as Documents shows every image approved.
9. Every tip, who got what and CarmaCars'' share: **Money** > **Tips**.

## Possible wrong person at pickup

At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.

1. A mismatch raises an urgent To do, **Possible wrong person at pickup**, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.
2. Open **Review the licence** on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press **View** on each to compare them side by side.
3. Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.
4. On a rental covered by the renter''s credit card, a card that is not in the renter''s own name is also raised as **Coverage problem at pickup**.

> Good to know: The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.

## Check e-Transfer (release 49)

Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses **Renter sent an e-Transfer** on the booking''s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, **Confirm received** records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and **Not received** sends it back to the rep with the reason. **See the screenshot** opens the booking''s Money tab. The connector''s etransfer_check does the same, previewed then confirmed.

## Sample-car requests and renter notes (release 50)

1. A request for a sample car (an example car on the site, not a real one) is in **Requests and offers** with the other requests, marked **Sample car: not a real car**, with up to three real cars free for the dates, the same class first. Press a car or **Send an offer** to offer it with the renter''s dates; **Open the enquiry** opens the lead, where an outcome takes it off the queue.
2. Renters add notes to an open request from their account. The latest shows on the request''s row; every note is on the booking under The request as sent, as **Notes added**. You get an alert for each one.
3. **Who referred you?** on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking''s history says who the renter named.
4. **Give to** on an extension and **Reassign** list every salesperson, field staff with Sales included.
5. An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use **Give to** to give one to a salesperson.

## No card processor: confirm pay later, or a car already out

While card payments are off (Settings: **Card payments**), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (**Invoices: how to pay CarmaCars**), and no card button.

- **Confirm, pay later** (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.
- **Car already out: record the pickup** (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter''s incident card works at once.
- Set the coverage as usual on the booking (**Protection**): with **Own insurance (OPCF 27)** the renter is asked to upload the policy and the OPCF 27.
- A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet''s To do asks to record the handover and the return, or a no-show.
',
  '<p class="gd-p">A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.</p><section class="gd-task" id="requests-offers-and-bookings-bookings-now-what-is-out-coming-back-and-owed" data-gd-task><h2 class="gd-h2">Bookings now: what is out, coming back and owed</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b>. It opens on <b class="gd-ui">Now</b>, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Out now</b>: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with <b class="gd-ui">Out (pickup not recorded)</b>. The car most likely left. Press <b class="gd-ui">Mark picked up</b>: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter&#39;s signature (or an Admin&#39;s reason), the agreement&#39;s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Coming back</b>: overdue, today and tomorrow, by the time each is due.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Going out</b>: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Money due</b>: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Free now</b>: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners&#39; cars are counted apart.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Placeholder bookings never show on Now.</div></aside><h3 class="gd-h3">Payment plans</h3><p class="gd-p">A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the <b class="gd-ui">Payment plan</b> card on Overview or Money, and press <b class="gd-ui">Change the plan</b>. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows <b class="gd-ui">Insurer billed</b> and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.</p></section><section class="gd-task" id="requests-offers-and-bookings-all-bookings" data-gd-task><h2 class="gd-h2">All bookings</h2><p class="gd-p">The <b class="gd-ui">All bookings</b> tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). <b class="gd-ui">Out now</b> shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-request-queue" data-gd-task><h2 class="gd-h2">The request queue</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Requests and offers</b>. The oldest waiting request is at the top.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: <b class="gd-ui">Turn into offer</b>, <b class="gd-ui">Follow up</b> or <b class="gd-ui">Open</b>. <b class="gd-ui">Decline</b> sits beside <b class="gd-ui">Turn into offer</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Waiting shows how long the renter has waited (&quot;12 min&quot;, &quot;3 h&quot;, &quot;2 days&quot;); red means past the first reply target (5 minutes, set in Program settings). <b class="gd-ui">Promise</b> counts down the 2 hours the site promises the renter.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; <b class="gd-ui">Active</b> always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing &gt; Leads &gt; Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/requests</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/820"><img src="/guides/img/admin-02-requests-desktop-6521282d.jpg" alt="" loading="lazy" decoding="async" width="1440" height="820"><span class="gd-pin" style="left:38.9%;top:29.9%" aria-hidden="true">1</span><span class="gd-pin" style="left:22.2%;top:43.3%" aria-hidden="true">2</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless &quot;Email the renter when their request expires that way&quot; is on in Program settings.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-answer-a-request-with-an-offer" data-gd-task><h2 class="gd-h2">Answer a request with an offer</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Turn into offer</b> opens the Review and offer tab. Anything to look at first is at the top: no Ontario main driver, a price line that sending would change, and other open requests or offers for the same renter or car and dates (an Admin can <b class="gd-ui">Decline</b> a request there). The tab shows the request as the renter sent it. The offer is already filled in from the request and the rate sheet: the price is on the right.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Nothing to change? Go to the message. To change the car, the dates, the rate type, the places, the rates and fees, the deposit or extras, open Change the car, dates, price or extras (only if needed). A place changed away from a delivery or a collection takes its fee box and its fee with it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The price on the right updates as you change things. Above the button, one line says what the renter gets: the car, the dates, the total due at booking, and whether the car is free.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add a message, then press <b class="gd-ui">Send the offer</b>, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options, inside the change section.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10069?tab=review</span></div><div class="gd-imgwrap" style="aspect-ratio:1200/1550"><img src="/guides/img/admin-03-booking-review-desktop-353f3707.jpg" alt="" loading="lazy" decoding="async" width="1200" height="1550"><span class="gd-pin" style="left:5%;top:6.5%" aria-hidden="true">1</span><span class="gd-pin" style="left:7.5%;top:45.8%" aria-hidden="true">2</span><span class="gd-pin" style="left:74.2%;top:42.6%" aria-hidden="true">3</span><span class="gd-pin" style="left:76.7%;top:98.1%" aria-hidden="true">4</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="5"><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Changed fields but not ready to send? Press <b class="gd-ui">Save without sending</b>. The panel &quot;The offer as the renter sees it&quot; shows the result.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Can&#39;t do it? Press <b class="gd-ui">Decline</b> and fill in Reason and any alternative.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Need an answer first? Press <b class="gd-ui">Ask the renter</b> to send a question.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10069?tab=review</span></div><div class="gd-imgwrap" style="aspect-ratio:500/80"><img src="/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg" alt="" loading="lazy" decoding="async" width="500" height="80"><span class="gd-pin" style="left:41.2%;top:52.5%" aria-hidden="true">6</span><span class="gd-pin" style="left:18%;top:52.5%" aria-hidden="true">7</span></div></div></figure></div><p class="gd-p">Opening a request takes it for you: everyone else sees &quot;Being answered by&quot; your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press <b class="gd-ui">Take over</b> to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.</p></section><section class="gd-task" id="requests-offers-and-bookings-send-an-offer-without-a-request" data-gd-task><h2 class="gd-h2">Send an offer without a request</h2><p class="gd-p">Press <b class="gd-ui">Send an offer</b> at the top of Bookings, or <b class="gd-ui">Send an offer without a request</b> on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.</p><p class="gd-p">The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press <b class="gd-ui">See every line</b>). What most offers never need is under each step&#39;s <b class="gd-ui">More options</b>, which stays open while something in it is used.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Who is renting and when</b>: find the renter by name, phone or email, or press <b class="gd-ui">Not on file? Add a new customer</b> (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Which car</b>: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Where they pick up and return</b>: at our location, we deliver or collect (the address and distance), an airport or the owner&#39;s location. The fee each one makes shows under it, Automatic or Set by hand.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">How damage is covered</b>: the renter&#39;s own insurance, a credit card or the Protection Plan. Its price can be changed in the Fees table under The price.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Extras</b>: add-ons, when the car has any.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">The price</b>: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and <b class="gd-ui">Fees</b>: one table, every fee in the order a lower price cuts it (young driver, Protection Plan, then the rest). Type a new amount in its box to set it by hand; <b class="gd-ui">Reset to automatic</b> undoes it. Below: how it is paid (card online and a card hold unless you change it under More options).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Send it</b>: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner&#39;s view, who found the client (an Admin) and the internal note. Above the button, <b class="gd-ui">Ready to send</b> or <b class="gd-ui">Missing:</b> with what is left; press Send and each missing field says what it needs. Press <b class="gd-ui">Send the offer to</b> the renter, or <b class="gd-ui">Save without sending</b> to keep it as a request for later. <b class="gd-ui">The offer as the renter sees it</b> is under the price.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No &quot;request received&quot; email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-change-an-offer-that-is-out" data-gd-task><h2 class="gd-h2">Change an offer that is out</h2><p class="gd-p">The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open <b class="gd-ui">More actions</b> on the booking and press <b class="gd-ui">Edit the offer</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Send the update</b>: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press <b class="gd-ui">Save without sending</b> and tell them yourself. After you save, the screen shows the offer as saved.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A confirmed booking is changed with <b class="gd-ui">Change the booking</b> (Propose a change, below).</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>No need to withdraw first. <b class="gd-ui">Withdraw the offer</b> is only for taking it back for good; <b class="gd-ui">Send again, later expiry</b> gives the renter more time, and <b class="gd-ui">Renter approved by phone</b> records a yes given on a call.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-edit-a-booking-that-has-started" data-gd-task><h2 class="gd-h2">Edit a booking that has started</h2><p class="gd-p">On a confirmed, on-trip or returned booking (an Admin: a closed one too), press <b class="gd-ui">Edit</b> at the top of the booking, or <b class="gd-ui">Extend</b> for a new return only.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking&#39;s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type why, if you like, and tick <b class="gd-ui">Email the renter what changed</b>, or leave it off for a silent correction. Press <b class="gd-ui">Show the effect</b>: the dates, rental, total and deposit before and after show, nothing saved yet. Then press <b class="gd-ui">Save the changes</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">What is open now shows at once: <b class="gd-ui">Email a pay link</b> or <b class="gd-ui">Text a pay link</b> for exactly that amount, <b class="gd-ui">Charge</b> the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking&#39;s history. A closed booking&#39;s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.</div></aside><p class="gd-p">In the form, type the <b class="gd-ui">Daily rate</b> and the rental charge follows (the days of the booking times the rate); type one of the two, not both. A car that is not in the fleet is typed in under the car list with <b class="gd-ui">The car is not in our fleet: add it</b>; it is not on our insurance until an Admin confirms it.</p></section><section class="gd-task" id="requests-offers-and-bookings-restore-a-version-of-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Restore a version of a confirmed booking</h2><p class="gd-p">Once a confirmed booking has been changed, Overview, in the folded <b class="gd-ui">Edit the booking</b> section, shows <b class="gd-ui">Versions of this booking</b>: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the version to go back to (its dates, days, car, rental charge and total are listed) and press <b class="gd-ui">Restore this version</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Type why, tick <b class="gd-ui">Tell the renter what changed</b> if they should know, and press <b class="gd-ui">Restore version</b> with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-fees-a-forgotten-fee-and-the-balance" data-gd-task><h2 class="gd-h2">Fees, a forgotten fee and the balance</h2><p class="gd-p">On the booking&#39;s Money tab, Fees lists each fee. Press <b class="gd-ui">Change or add a fee</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Save the fees</b>. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The renter is emailed what changed, unless you turn off Tell the renter by email. A dearer fee is a balance with a Pay button on their booking; a lower one is a credit that waits in Finance for approval. While an offer is out, its next version goes to them instead. On a returned, cancelled or expired booking, <b class="gd-ui">Charge with an invoice</b> bills a fee on an invoice of its own with its pay link; the renter also finds it on Your trips.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on. To remove a fee, type 0 and the reason: an Admin removes a charge of its own or the short-notice upcharge even on a confirmed or on-trip booking.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Changing the amount of a line on the Money tab changes the booking&#39;s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with <b class="gd-ui">Change the total</b>: the difference goes on the rental charge.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-a-renter-with-only-a-debit-or-prepaid-card" data-gd-task><h2 class="gd-h2">A renter with only a debit or prepaid card</h2><p class="gd-p">A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the booking&#39;s Money tab, press <b class="gd-ui">Allow debit and prepaid cards for this booking</b> and type the reason. Who and when are kept, and the change is in the booking&#39;s history.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The booking&#39;s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Require a credit card again</b> turns it off.</div></li></ol></div><p class="gd-p">The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, <b class="gd-ui">Card types accepted</b>, can open debit and prepaid cards to every booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-correct-a-renter-s-details" data-gd-task><h2 class="gd-h2">Correct a renter&#39;s details</h2><p class="gd-p">On the renter&#39;s page (People, Renters) or on any of their bookings, <b class="gd-ui">Edit renter</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick <b class="gd-ui">Email the renter a link to set a password</b> to send one there. Unsigned agreements and offers go to the new address.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the renter</b>. An email that another renter has is refused with their name; the same phone is a warning.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. <b class="gd-ui">Merge into this record</b> moves the other record&#39;s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-the-money-tab-rental-charges-and-security-deposit" data-gd-task><h2 class="gd-h2">The Money tab: Rental charges and Security deposit</h2><p class="gd-p">The booking&#39;s Money tab opens on a strip with the three numbers that matter: <b class="gd-ui">Rental due</b>, <b class="gd-ui">Deposit</b> (one word: Not collected, Held, Charged, Released or Partly kept) and <b class="gd-ui">Total paid</b>. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.</p><p class="gd-p"><b class="gd-ui">Rental charges</b>: each line of the price and the total, Paid, then Balance due.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The one main button, Collect (the amount) rental: choose how. <b class="gd-ui">The card on file</b> charges it now (Finance or an Admin); <b class="gd-ui">A payment link by text</b> or <b class="gd-ui">A payment link by email</b> sends the renter the secure card form; <b class="gd-ui">On this device: hand it to the renter</b> opens it for the renter to type; <b class="gd-ui">Cash, e-Transfer or another way (record it)</b> records money received (an e-Transfer, cheque or transfer needs its reference). An e-Transfer sent to CarmaCars records itself: the bank&#39;s email is matched to its booking within minutes and split between the rental and the deposit. Do not record it by hand; the site refuses the same e-Transfer twice. When the booking is not certain, you get one To do with the best guess. For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer&#39;s part and money already received another way are left out). The renter gets a receipt; <b class="gd-ui">Print</b> prints one to hand over.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">A later charge</b> (before the return): on the card on file, by a link, on this device, or recorded. Choose the <b class="gd-ui">Reason</b> from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter&#39;s receipt shows the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A renter&#39;s card is saved by itself when they pay by card. The fees (<b class="gd-ui">Change or add a fee</b>), failed card payments (<b class="gd-ui">Paid another way</b>), payments received another way and <b class="gd-ui">Refund</b> sit in this panel too. The history lists rental payments only.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press <b class="gd-ui">Confirm the booking</b>).</div></li></ol></div><p class="gd-p"><b class="gd-ui">Security deposit</b>: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Not collected: the one main button, Collect (the amount) deposit. <b class="gd-ui">Hold on the card on file</b> places the hold now (Finance or an Admin); <b class="gd-ui">A deposit hold link by text</b> or <b class="gd-ui">A deposit hold link by email</b>, or <b class="gd-ui">A hold on this device: hand it to the renter</b>; <b class="gd-ui">Charge the card on file as the deposit</b> only when no hold can be placed; <b class="gd-ui">Cash or e-Transfer (record it)</b>. The rental balance is not touched.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says <b class="gd-ui">Deposit link texted</b> and when it was opened. No mobile number, or the text not sent: a task <b class="gd-ui">Deposit link not sent</b>. <b class="gd-ui">Settings</b>, then Site settings, Deposit link by text: on or off, and the hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Held, while the car is out: <b class="gd-ui">Release</b> (an Admin, with the reason), <b class="gd-ui">Keep part (damage/fees)</b> with the amount and the reason from the list, or <b class="gd-ui">Re-authorize the hold</b> on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert <b class="gd-ui">Deposit hold not re-authorized</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Hold expired</b>: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and <b class="gd-ui">Charge the card on file instead</b> opens the later charge with the amount and the reason filled in.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">After the return: <b class="gd-ui">Settle the deposit</b> (below).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Waive the deposit</b> (an Admin, before it is taken), <b class="gd-ui">Change the debit deposit</b> (any amount of 0 or more, with a reason; 0 waives it, empty means the standard multiple), and <b class="gd-ui">Allow debit and prepaid cards for this booking</b> sit in this panel. The history lists deposit payments only. <b class="gd-ui">Change the deposit amount</b> on a deposit held on a card places the new hold first and releases the old one after it. If the card refuses, nothing changes.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press <b class="gd-ui">Returned</b> with the reference or receipt number.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-settle-the-deposit" data-gd-task><h2 class="gd-h2">Settle the deposit</h2><p class="gd-p">The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking&#39;s Money tab, under Deposit, press <b class="gd-ui">Settle the deposit</b>. Issue the Check-out statement first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Damage: <b class="gd-ui">Keep the whole deposit (damage)</b> turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. <b class="gd-ui">Bill damage</b> adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Settle</b>. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-a-booking" data-gd-task><h2 class="gd-h2">A booking</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Bookings</b>, then a booking number. Or type the number in the search box.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tabs: Overview, Money, Changes, History, and Drivers and documents.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">At the top, one summary: the dates and places, the car, the renter, the days, the total and who pays. Overview shows it once; the price lines are folded (the Money tab has the payments). Edit the booking (with its versions), Renter details, the Billing schedule and the request with its offers are folded sections: open the one you need.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open tasks for this booking show only when there are some. The Protection card says how damage to the car is covered: <b class="gd-ui">Change protection</b> shows the three options side by side, each with its price change and the new total. Pick one, add what it needs and the reason, then press the Switch to button.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Top right: <b class="gd-ui">Email the renter</b> and <b class="gd-ui">More actions</b>, the menu with <b class="gd-ui">Edit the offer</b>, <b class="gd-ui">Stop blocking the calendar</b>, <b class="gd-ui">Cancel for the renter</b>, <b class="gd-ui">Cancel by CarmaCars</b> and the rest.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Under the booking number: <b class="gd-ui">Next step</b>, what happens next and who does it, with one button for that step (for example <b class="gd-ui">Send the offer</b>, <b class="gd-ui">Sign on this device</b> or <b class="gd-ui">Check in the car</b>); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10065</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/960"><img src="/guides/img/admin-04-booking-desktop-b56b668a.jpg" alt="" loading="lazy" decoding="async" width="1440" height="960"><span class="gd-pin" style="left:50%;top:46.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:85.4%;top:14.5%" aria-hidden="true">4</span><span class="gd-pin" style="left:22.9%;top:26.8%" aria-hidden="true">5</span></div></div></figure></div></section><section class="gd-task" id="requests-offers-and-bookings-check-a-car-out-or-in" data-gd-task><h2 class="gd-h2">Check a car out or in</h2><p class="gd-p">From the booking, with your phone or a tablet: the same checklist field staff use.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A confirmed booking shows <b class="gd-ui">Check in (pickup)</b> under Check-in, check-out and signing; a booking on rent shows <b class="gd-ui">Check out (return)</b>. Today lists the check-ins and check-outs due, each with <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press <b class="gd-ui">See the photo report</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Fleet, Sales and Customer service check cars out and in the same way from their own booking page.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-the-photo-report-late-returns-and-the-return-charges" data-gd-task><h2 class="gd-h2">The photo report, late returns and the return charges</h2><p class="gd-p">Under Check-in, check-out and signing, press <b class="gd-ui">Photo report</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see &quot;A late return is a choice&quot;). The fuel is a suggested line: the car&#39;s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not charging one? Press <b class="gd-ui">Waive</b> beside it and give the reason: it stays waived if the charges are worked out again.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The time was wrong? Press <b class="gd-ui">Correct the check-out time</b> (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times. The odometer or fuel is missing or wrong? Press <b class="gd-ui">Correct the readings</b>, type what the dashboard photo shows and where it comes from. The km and fuel are worked out again and billed by themselves a day after the return.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.</div></li></ol></div><h3 class="gd-h3">The renter says the car is back</h3><p class="gd-p">Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap <b class="gd-ui">I&#39;ve returned the car</b> link, and the renter&#39;s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows <b class="gd-ui">Returned, waiting for confirmation</b>, and Fleet gets an urgent To do: &quot;The renter says the car is back&quot;.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking. The card <b class="gd-ui">The renter says the car is back</b> shows what the renter gave, marked renter-provided, with their photos.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the car: the return place, the tracker, the photos.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Confirm</b> to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter&#39;s photos join the check-out report.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Or press <b class="gd-ui">Deny</b> and say why. The renter gets your reason by email and text, and the overdue notices start again.</div></li></ol></div><p class="gd-p">Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.</p></section><section class="gd-task" id="requests-offers-and-bookings-signatures-on-the-spot-or-by-link" data-gd-task><h2 class="gd-h2">Signatures on the spot, or by link</h2><p class="gd-p">The renter or an additional driver signs the rental agreement on your device, or on their own phone.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">While a signature is missing, the booking shows <b class="gd-ui">Sign now on this device</b>, <b class="gd-ui">Email the signing link</b> and <b class="gd-ui">Text the signing link</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">No agreement made yet (the renter has not saved their details at home)? <b class="gd-ui">Sign now on this device</b> still shows: press <b class="gd-ui">Prepare the agreement to sign now</b> and it is made on the spot.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Sign now on this device</b>: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press <b class="gd-ui">Hand the device to</b> and their name.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">They read both agreements (CarmaCars&#39; and Blind Spot&#39;s), tick the statements and sign. Then <b class="gd-ui">Back to the staff view</b> for the next signer.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy&#39;s signature record page.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-rental-agreements-every-version-every-field" data-gd-task><h2 class="gd-h2">Rental agreements: every version, every field</h2><p class="gd-p">The booking&#39;s Rental agreements card: the current version of CarmaCars&#39; and Blind Spot&#39;s agreements, every earlier one, and what is still blank.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows &quot;Agreement v3 waiting for signature&quot;. A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check-in makes the &quot;as picked up&quot; copy (time out, km out, fuel out, the car&#39;s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Every version</b> lists each one with what changed and both PDFs. <b class="gd-ui">Resend the signing links</b>, or press the button with their first name beside it to have them sign on your phone or tablet.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The card lists what the agreements still print blank (a licence expiry, the insurer&#39;s policy number, the insured vehicle, a VIN). Type the values and press <b class="gd-ui">Save the missing fields</b>: the agreements follow.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press <b class="gd-ui">Override</b>; the reason is in the booking&#39;s history.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Make the agreements again</b> checks both against the booking at once (they also follow every change by themselves).</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t"><b class="gd-ui">Edit the wording</b> (Admin only) changes CarmaCars&#39; agreement text for this booking: press <b class="gd-ui">Change</b> beside a clause, edit its text, say why and press <b class="gd-ui">Save the wording</b>; <b class="gd-ui">Add</b> writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot&#39;s form (the insurer&#39;s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and <b class="gd-ui">Every version</b> shows each clause before and after.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-signing-that-holds-up-in-a-dispute" data-gd-task><h2 class="gd-h2">Signing that holds up in a dispute</h2><p class="gd-p">Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner&#39;s link, the partner, investment and staff agreements.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press <b class="gd-ui">Verify by code (optional)</b>, and Program settings, E-signing, <b class="gd-ui">ask for a one-time code</b> makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">They say they read the documents, initial the key terms (each initials box is saved with <b class="gd-ui">Save initials</b>; <b class="gd-ui">Clear</b> takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement&#39;s three confirmations, Form C&#39;s acknowledgments, Schedule C, the staff agreement&#39;s confidentiality), two consents and the drawn signature. Form C&#39;s witness still types their name beside the owner.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at <span class="gd-url">carmacars.ca/verify</span>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Esign typed fallback.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-card-disputes-the-evidence-pack" data-gd-task><h2 class="gd-h2">Card disputes: the evidence pack</h2><p class="gd-p">Everything that proves the rental, in one PDF for the card dispute.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">When a card payment is disputed, the evidence pack is built by itself from the card dispute notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks when the processor gives them. To do gets an urgent task.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider&#39;s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The cover letter is written for the dispute&#39;s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Photos are made smaller to fit 4.5 MB, never left out.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Open the booking: the Rental agreements card shows the pack. Press <b class="gd-ui">Download</b> to check it, then press <b class="gd-ui">Send to Airwallex</b> on the Dispute evidence pack before the evidence date: the renter&#39;s licence and selfie, the condition report photos and the rental facts go to Airwallex on the dispute itself, and the pack is marked submitted. For a pack that goes elsewhere (a bank, an insurer, small claims), send the PDF there and press <b class="gd-ui">Mark submitted</b>. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Build the dispute evidence pack</b> makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds <b class="gd-ui">Dispute pack: e-Transfer or cash renter</b>, <b class="gd-ui">Pack for insurer billing</b> or <b class="gd-ui">Small claims court bundle</b> (download it).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">To set the deadline: on the Rental agreements card open <b class="gd-ui">Dispute evidence pack</b>, choose the <b class="gd-ui">Evidence deadline</b> and press <b class="gd-ui">Prepare the pack</b>. The checklist shows what it holds: the renter&#39;s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t">Another person&#39;s ID (the renter&#39;s partner, a second driver): type <b class="gd-ui">Whose ID</b> (for example &quot;Partner: full name&quot;), choose the <b class="gd-ui">Photo of the ID</b> (JPEG or PNG) and press <b class="gd-ui">Add the ID</b>. It is kept with the booking and the pack is built again with it, beside the renter&#39;s licence and selfie.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t"><b class="gd-ui">Download the pack</b> to check it, then press <b class="gd-ui">Send to Airwallex</b> before the deadline (or send it where it goes and press <b class="gd-ui">Mark submitted</b>). Only an Admin sends or marks it.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-evidence-for-every-fee" data-gd-task><h2 class="gd-h2">Evidence for every fee</h2><p class="gd-p">Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Fee</th><th scope="col">Evidence</th></tr></thead><tbody><tr><td>Late return</td><td>The return time, the Tracker location at the return, the late notices sent</td></tr><tr><td>Kilometres, fuel</td><td>The readings at pickup and return, and the pickup and return photos</td></tr><tr><td>Toll</td><td>The 407 statement line, and the Tracker route</td></tr><tr><td>Ticket</td><td>The ticket notice PDF</td></tr><tr><td>Speeding</td><td>The Tracker speed readings and map</td></tr><tr><td>Smoking, cleaning</td><td>The guided photos (3 or more) and a written description</td></tr><tr><td>Damage</td><td>The close-ups at the return, compared with the pickup photos</td></tr><tr><td>Non-return, improper return, theft</td><td>The Tracker, the notices, the tow, impound, police or repossession receipts</td></tr><tr><td>Tires and roadside</td><td>The provider&#39;s invoice and photos</td></tr><tr><td>Add-ons, young driver, delivery</td><td>The booking record and the signed clause</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee whose evidence is missing shows <b class="gd-ui">Needs evidence: not charged yet</b> on the booking&#39;s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled &quot;Field:&quot;), Fleet or Finance with exactly what to capture.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Attach evidence</b> on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Until it is complete the fee stays off the renter&#39;s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin may press <b class="gd-ui">Charge without evidence</b> with the reason; it is kept on the line, in the booking&#39;s history and in a dispute pack.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-return-charges" data-gd-task><h2 class="gd-h2">Return charges</h2><p class="gd-p">On the Money tab, <b class="gd-ui">Add a return charge</b> (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars&#39; revenue, not the owner&#39;s:</p><ul class="gd-ul"><li>Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.</li><li>Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.</li><li>Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.</li><li>Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter&#39;s. &quot;Roadside assistance included&quot; on the site stays true: the line is included, the service costs are the renter&#39;s.</li></ul><p class="gd-p">A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-licence-before-an-offer-is-accepted" data-gd-task><h2 class="gd-h2">The licence before an offer is accepted</h2><p class="gd-p">Front, back and a selfie, from the request on.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Review the images as usual with <b class="gd-ui">Review documents</b>: the card Renter documents is on Review and offer too.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The switch is in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Booking requests and offers: Booking licence required (on), with the selfie (on).</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-the-licence-reader" data-gd-task><h2 class="gd-h2">The licence reader</h2><p class="gd-p">Every licence photo is read on upload: the back&#39;s barcode first, else the vision model.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The renter&#39;s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Review documents</b> shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver&#39;s Ontario licence. Staff still approve.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Driver&#39;s licence reader: <b class="gd-ui">Approve automatically when every check passes</b> (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Primary driver must hold an Ontario licence</b> (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs &quot;Primary driver: Ontario licence needed&quot; and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, <b class="gd-ui">Let it go (staff) or undo (Admin)</b>: undo puts the first main driver back; let it go needs a reason.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-renter-documents-licence-and-proof-of-coverage" data-gd-task><h2 class="gd-h2">Renter documents: licence and proof of coverage</h2><p class="gd-p">A renter&#39;s licence photos, selfie and proof of coverage (OPCF 27 or a credit card&#39;s rental coverage) are checked before the handover. You check them yourself; no task is needed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A booking with documents waiting is a line on To do: &quot;Check &#39;s documents for booking &quot;, marked Now when the pickup is within two days. Press <b class="gd-ui">Review documents</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The pop-up shows each driver&#39;s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">What to check is written once at the top. One wrong? Open <b class="gd-ui">Reject this one</b> under it, type the reason the renter reads and press <b class="gd-ui">Reject</b>: they are asked for a new one.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Then press <b class="gd-ui">Approve all</b>: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under <b class="gd-ui">Other documents</b>. Anything the system refuses is named with the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The same pop-up is on the booking: the card Renter documents (<b class="gd-ui">Review documents</b>) on Overview and on Drivers and documents.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has <b class="gd-ui">View</b>: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads <b class="gd-ui">Removed on</b> and the date, with nothing to open. Owners never see these documents.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The site checks each licence by itself: the photos, the name, the date of birth, the expiry, the class and the province. It asks the renter for what is missing, and the person at the handover compares the face. You get a To do, &quot;allow this licence or not?&quot;, only when the renter was asked and the licence still may not drive within a day of the pickup, or when the face does not match.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Each opening of a renter&#39;s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says &quot;checked in person&quot;. Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer&#39;s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-payments-by-day" data-gd-task><h2 class="gd-h2">Payments by day</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Payments</b>, the <b class="gd-ui">By day</b> tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press <b class="gd-ui">Show</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Totals by method and for each day; cards read as the card and its last four digits, never a code.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The cash drawer: expected (cash in less cash given back) against the count Finance records with <b class="gd-ui">Record the count</b>; a difference shows over or short.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Refunds waiting: every refund asked for anywhere with the policy maths. <b class="gd-ui">Approve</b> or <b class="gd-ui">Decline</b> with the reason in the row, then <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Export CSV</b> for the bookkeeper.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-propose-a-change-to-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Propose a change to a confirmed booking</h2><p class="gd-p">The renter gets an email and answers on their booking. The calendar moves only when they accept.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking&#39;s Changes tab. Under Propose a change, set the new pickup, return or car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write the Reason, for the renter. They read it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Preview the price</b>, then <b class="gd-ui">Send to the renter</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10065?tab=changes</span></div><div class="gd-imgwrap" style="aspect-ratio:1200/520"><img src="/guides/img/admin-05-booking-changes-desktop-97008b21.jpg" alt="" loading="lazy" decoding="async" width="1200" height="520"><span class="gd-pin" style="left:17.5%;top:33.7%" aria-hidden="true">1</span><span class="gd-pin" style="left:9.2%;top:50%" aria-hidden="true">2</span><span class="gd-pin" style="left:38.3%;top:71.2%" aria-hidden="true">3</span><span class="gd-pin" style="left:12.9%;top:91.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="requests-offers-and-bookings-who-a-booking-is-credited-to" data-gd-task><h2 class="gd-h2">Who a booking is credited to</h2><p class="gd-p">Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">To give it to someone else, press <b class="gd-ui">Reassign</b>, choose who (or Nobody), say whether they sourced the client and write the reason. The booking&#39;s history and the audit log keep it, and the deal stays in the same week and month.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Someone said they sourced a website request? The credit line shows the claim: press <b class="gd-ui">Credit them</b> or <b class="gd-ui">Not theirs</b>, with a reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press <b class="gd-ui">Mark reviewed</b> once you have looked at it.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A request keeps the lead-time adjustment of the moment it came in (&quot;Short-notice pricing +10%&quot; or &quot;Booked ahead −5%&quot;), through the offer and the payment. To change it, open the booking&#39;s review screen, <b class="gd-ui">More options</b>, <b class="gd-ui">Lead-time pricing (%)</b>: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The rental never goes below the car&#39;s minimum daily rate or above its maximum (its price limits, set by the owner or on the car&#39;s Rates tab), whatever the discount, promo code or lead-time pricing: a line &quot;Minimum daily rate for this car&quot; or &quot;Maximum daily rate for this car&quot; brings it back. Only an Admin allows a price outside them: <b class="gd-ui">More options</b>, <b class="gd-ui">Allow a price outside the car&#39;s price limits (Admin only)</b>, with the reason.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-review-requests" data-gd-task><h2 class="gd-h2">Review requests</h2><p class="gd-p">Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Message</th><th scope="col">When</th></tr></thead><tbody><tr><td>Mid-trip check</td><td>Rentals of 2 days or more, 24 hours after the pickup: &quot;How is the car? Reply or call if anything is off.&quot; No review ask.</td></tr><tr><td>Review request</td><td>1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google.</td></tr><tr><td>Reminder</td><td>24 hours after the request.</td></tr><tr><td>Final follow-up</td><td>7 days after the request. Nothing more after it.</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Ask for a review</b> sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press <b class="gd-ui">Send anyway</b> to send it now.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Mark reviewed</b> stops the messages when the renter tells you they already reviewed.</div></li></ol></div><p class="gd-p">The messages also stop by themselves when the renter presses &quot;I already left a review&quot;, leaves a review on the site, unsubscribes, or a Google review is matched to them. <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Reviews</b> has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees &quot;Something wasn&#39;t right? Tell us directly&quot;.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-what-the-owner-sees-and-owner-deductions" data-gd-task><h2 class="gd-h2">What the owner sees, and owner deductions</h2><p class="gd-p">Each booking on an owner&#39;s or partner&#39;s car shows the card What the owner sees at the top of its page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Hide from the owner</b> keeps the booking&#39;s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Show to the owner</b> shows it now. Approving the statement shows every hidden booking on it by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder&#39;s or the owner&#39;s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add a rental and Send an offer have What the owner sees. It starts from Settings &gt; Program, Owners and fleet: Owners see a booking&#39;s revenue (right away by default).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On the Money tab, Owner deductions on this booking: <b class="gd-ui">Add a booking expense</b> (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Set the Revenue Share for this booking</b> applies within the car&#39;s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. <b class="gd-ui">Back to the car&#39;s terms</b> undoes it.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Add a rental has the same under The car&#39;s owner.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The owner&#39;s statement carries each booking that counts toward the owner&#39;s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with &quot;Counts toward the owner&#39;s revenue&quot; off. The booking page says when a booking is not part of the owner&#39;s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-email-the-renter-or-the-adjuster" data-gd-task><h2 class="gd-h2">Email the renter or the adjuster</h2><p class="gd-p">Press <b class="gd-ui">Email the renter</b> at the top of a booking, or open its <b class="gd-ui">Messages &amp; history</b> section.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Write a <b class="gd-ui">Subject</b> and a <b class="gd-ui">Message</b>, or pick a <b class="gd-ui">Quick reply</b> to start from (Settings &gt; Quick replies keeps them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Email the renter</b>. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On a booking an insurer pays, choose <b class="gd-ui">From</b>: CarmaCars, or Blind Spot Car Rental (insurance). <b class="gd-ui">Email the adjuster</b> writes to the adjuster&#39;s email on the booking (Insurance claim), always from Blind Spot Car Rental.</div></li></ol></div><p class="gd-p">The <b class="gd-ui">Messages &amp; history</b> section is the booking&#39;s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Emails go out through the same daily limit as every email (the line under the form shows today&#39;s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from <b class="gd-ui">People</b> &gt; <b class="gd-ui">Renters</b>, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.</div></aside><h3 class="gd-h3">Record the pickup or the return now (details later)</h3><p class="gd-p">When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking&#39;s <b class="gd-ui">Check-in, check-out and signing</b> card has <b class="gd-ui">Record the pickup now (details later)</b> on a confirmed booking and <b class="gd-ui">Record the return now (details later)</b> while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task <b class="gd-ui">Add the photos and readings for CC-...</b>. A car overdue or due back today also has <b class="gd-ui">Returned</b>: on the To do list (Check-ins and check-outs today), on Bookings &gt; Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter&#39;s signature on the check-in report an Admin&#39;s reason too. Later, <b class="gd-ui">Add the check-in (or check-out) photos and readings</b> opens the usual checklist (photos, readings, your signature): the task closes when it is saved.</p><p class="gd-p">The Agreement card says <b class="gd-ui">Waiting for the renter&#39;s details</b> when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.</p><h3 class="gd-h3">Find a booking</h3><p class="gd-p"><b class="gd-ui">Bookings</b> has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter&#39;s or a driver&#39;s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.</p><h3 class="gd-h3">Record a card payment taken outside the site</h3><p class="gd-p">A card taken in the Airwallex dashboard, outside the site, is recorded on the booking&#39;s <b class="gd-ui">Money</b> tab with <b class="gd-ui">Record card payment</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose what it paid: <b class="gd-ui">Rental and fees</b>, <b class="gd-ui">Rental</b>, <b class="gd-ui">Fees</b>, <b class="gd-ui">Later charges</b> or <b class="gd-ui">Deposit hold</b>, and where it was taken.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type the <b class="gd-ui">Last 4 digits</b> and the amount. An Airwallex payment id (int_..., from the payment in the Airwallex dashboard) is optional for a payment: press <b class="gd-ui">Look up</b> and the amount and last 4 digits are checked against Airwallex.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Record it</b>. A payment confirms a booking waiting for payment, as any payment does.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A deposit hold needs its Airwallex payment id, so it can be captured or released from <b class="gd-ui">Settle the deposit</b>. It is recorded as held, with the usual release reminders. A deposit hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.</div></aside><h3 class="gd-h3">Link a payment taken outside the platform</h3><p class="gd-p">A charge or a card deposit taken in the Airwallex dashboard or through an Airwallex payment link is linked to its booking by an Admin, on the booking&#39;s <b class="gd-ui">Money</b> tab: <b class="gd-ui">Link a payment taken outside the platform</b>, in the rental panel or the deposit panel.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Paste the Airwallex payment id (int_..., from the payment in the Airwallex dashboard). <b class="gd-ui">Look up</b> shows what Airwallex says: the amount, paid or a hold, and the card.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Link as a rental payment</b> or <b class="gd-ui">Link as the deposit</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured.</div></aside><h3 class="gd-h3">Credit card coverage: the same card</h3><p class="gd-p">When the renter&#39;s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box <b class="gd-ui">This is the same card</b>. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press <b class="gd-ui">Allow another card</b> and give the reason (an Admin).</p></section><section class="gd-task" id="requests-offers-and-bookings-booked-as-soon-as-the-renter-accepts-release-28" data-gd-task><h2 class="gd-h2">Booked as soon as the renter accepts (release 28)</h2><p class="gd-p">A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car&#39;s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: <b class="gd-ui">Booked, payment due</b> and <b class="gd-ui">Pickup not recorded</b>. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.</p><ul class="gd-ul"><li><b class="gd-ui">Booked, payment due</b> To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.</li><li>Record the pickup To do: a pickup time that passed with nothing recorded, as before.</li></ul><p class="gd-p">When you send an offer, <b class="gd-ui">The offer as the renter sees it</b> sits right under <b class="gd-ui">Send the offer</b>: check it before you press it.</p></section><section class="gd-task" id="requests-offers-and-bookings-changes-after-signing-an-amended-agreement-no-new-signature" data-gd-task><h2 class="gd-h2">Changes after signing: an amended agreement, no new signature</h2><p class="gd-p">The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked <b class="gd-ui">Amended</b> with the date, carrying the renter&#39;s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).</p></section><section class="gd-task" id="requests-offers-and-bookings-check-in-and-check-out-on-one-screen" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen</h2><p class="gd-p">On the booking page, <b class="gd-ui">Check in (pickup)</b> and <b class="gd-ui">Check out (return)</b> are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) are shown as a plain list to guide you: nothing to tick. Nothing is required but the time; the renter&#39;s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.</p></section><section class="gd-task" id="requests-offers-and-bookings-type-into-the-blind-spot-agreement" data-gd-task><h2 class="gd-h2">Type into the Blind Spot agreement</h2><p class="gd-p">On the <b class="gd-ui">Rental agreements</b> card, <b class="gd-ui">Type into the Blind Spot agreement</b> shows each box as the form prints it. Change a value and <b class="gd-ui">Save the corrections</b>: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. <b class="gd-ui">Preview the filled form</b> opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&amp;LDW and PAP/PEC. A box you typed shows the <b class="gd-ui">Original</b> the form printed, and <b class="gd-ui">Edit log</b> lists every change with who made it and when. Typed charges do not change the totals: change the booking&#39;s fees to change what is billed.</p></section><section class="gd-task" id="requests-offers-and-bookings-reopen-an-expired-offer-release-28" data-gd-task><h2 class="gd-h2">Reopen an expired offer (release 28)</h2><p class="gd-p">An expired offer reopens in one click: <b class="gd-ui">Reopen offer</b> on the booking or on the <b class="gd-ui">Expired</b> filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press <b class="gd-ui">Ask to reopen this offer</b>: you get the To do &quot;Renter wants expired offer reopened&quot; and an alert, as for a new request.</p><p class="gd-p">An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say <b class="gd-ui">Pickup time has passed: update it</b> and do not send until you move the pickup.</p></section><section class="gd-task" id="requests-offers-and-bookings-one-booking-page-six-sections-release-31" data-gd-task><h2 class="gd-h2">One booking page, six sections (release 31)</h2><p class="gd-p">A booking has six sections: <b class="gd-ui">Overview</b> (the next step; the review and offer while it is being arranged), <b class="gd-ui">Money</b>, <b class="gd-ui">Drivers &amp; documents</b> (with the agreement), <b class="gd-ui">Car &amp; handovers</b> (the check-in and check-out, the photo report, signing on this device, what the owner sees), <b class="gd-ui">Messages &amp; history</b> (with the review request) and <b class="gd-ui">Claims &amp; extras</b> (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.</p><p class="gd-p">Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have <b class="gd-ui">Claims &amp; extras</b>; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.</p><p class="gd-p">Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. <b class="gd-ui">Clear</b> removes every filter; the last one you used comes back next time on this device.</p></section><section class="gd-task" id="requests-offers-and-bookings-charge-the-renter-after-the-return" data-gd-task><h2 class="gd-h2">Charge the renter after the return</h2><p class="gd-p">Once the car is back, the Money tab has one action for everything owed after the trip: <b class="gd-ui">Charge the renter</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Charge the renter</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the <b class="gd-ui">Reason</b> from the list and add a note if it helps (Other needs its note). Enter the <b class="gd-ui">Amount</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Charge $...</b>. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Release</b> stays its own button. The renter&#39;s receipt shows the reason.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-deposit-charged-to-a-debit-or-prepaid-card" data-gd-task><h2 class="gd-h2">A deposit charged to a debit or prepaid card</h2><p class="gd-p">When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the <b class="gd-ui">Card processing fee for a debit deposit</b> (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab&#39;s history and the receipt show it; the deposit refund returns the deposit only.</p></section><section class="gd-task" id="requests-offers-and-bookings-what-the-renter-sees-still-to-do" data-gd-task><h2 class="gd-h2">What the renter sees still to do</h2><p class="gd-p">While a booking waits to be signed and paid, the Next step quotes the renter&#39;s own Sign and pay card, for example: The renter sees: &quot;Two steps left: sign the rental agreement, then pay $...&quot;. Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.</p></section><section class="gd-task" id="requests-offers-and-bookings-override-a-pickup-or-a-return-that-must-go-ahead-release-33" data-gd-task><h2 class="gd-h2">Override a pickup or a return that must go ahead (release 33)</h2><p class="gd-p">Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show <b class="gd-ui">What stops the pickup now</b> (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement&#39;s claim details, the tracker; at a return, an odometer lower than at pickup.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Override and record the pickup</b> (or the return).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking&#39;s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.</div></li></ol></div><p class="gd-p">When staff (Fleet, customer service, Sales, field staff) need it, they press <b class="gd-ui">Ask an Admin to override the pickup</b> (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press <b class="gd-ui">Approve</b> (one tap) and it is recorded with the time they entered, or <b class="gd-ui">Decline</b> with a note. The request also shows on the booking page, with Approve and Decline.</p></section><section class="gd-task" id="requests-offers-and-bookings-record-a-past-trip-release-33" data-gd-task><h2 class="gd-h2">Record a past trip (release 33)</h2><p class="gd-p">A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press <b class="gd-ui">Record a past trip</b>. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in <b class="gd-ui">Returned</b>, the late return charges follow the actual return time, and the deposit can be settled. The car&#39;s status today is left as it is, and the renter is not sent a &quot;your rental started&quot; email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.</p></section><section class="gd-task" id="requests-offers-and-bookings-book-it-now-an-offer-that-is-a-booking-at-once-release-33" data-gd-task><h2 class="gd-h2">Book it now: an offer that is a booking at once (release 33)</h2><p class="gd-p">When you send an offer (answering a request, or <b class="gd-ui">Send an offer</b> without one), tick <b class="gd-ui">Book it now (no renter approval)</b> above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the <b class="gd-ui">Sign and pay</b> page to sign and pay (the &quot;approve your offer&quot; email is not sent). To have them sign and pay with you, open the booking: <b class="gd-ui">Sign now on this device</b>, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: <b class="gd-ui">Approve</b> in one tap books it the same way. The booking&#39;s history says who booked it and that the renter did not approve it.</p><p class="gd-p">Already sent the offer? Tell Claude or the assistant: &quot;Book the offer of CC-10482 now, the renter agreed by phone&quot;. Claude&#39;s connector has the tool <b class="gd-ui">Book an offer now</b>, and <b class="gd-ui">Send an offer</b> and <b class="gd-ui">Make an offer</b> take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-request-replaced-by-a-newer-one" data-gd-task><h2 class="gd-h2">A request replaced by a newer one</h2><p class="gd-p">When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: <b class="gd-ui">Replaced by #CC-10483</b> on the old one and <b class="gd-ui">Replaces #CC-10482</b> on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-protection-release-41" data-gd-task><h2 class="gd-h2">Change protection (release 41)</h2><p class="gd-p">How damage to the car is covered is one control on the booking page: the <b class="gd-ui">Protection</b> card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Change protection</b>. A small window lists the three options: <b class="gd-ui">Own insurance (OPCF 27)</b>, <b class="gd-ui">Credit card coverage</b> and <b class="gd-ui">Protection Plan</b>, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The rule is the same as on the renter&#39;s page: credit card coverage needs the renter&#39;s card picked from the coverage list, a card that covers this car, and the renter&#39;s confirmation that they pay with it; OPCF 27 needs the renter&#39;s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write the reason (required; the renter reads it) and press <b class="gd-ui">Change protection</b>.</div></li></ol></div><p class="gd-p">What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.</p><p class="gd-p">A renter&#39;s request to leave the Protection Plan shows on the same card with their proof (<b class="gd-ui">Open the proof</b>). Customer service or an Admin presses <b class="gd-ui">Approve</b> (the change is made and the coverage confirmed) or <b class="gd-ui">Decline</b> with a note the renter reads. The task &quot;The renter asks to leave the Protection Plan&quot; opens the booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-the-car-before-pickup" data-gd-task><h2 class="gd-h2">Change the car before pickup</h2><p class="gd-p">On a request, an offer or a confirmed booking that is not picked up yet, press <b class="gd-ui">Change the car</b> at the top of the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Say why the car changes, then press <b class="gd-ui">Change the car</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The price comes from the new car&#39;s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An offer is sent again with the new car: that offer is the renter&#39;s one email.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On a confirmed booking, more to pay is left open: the renter sees <b class="gd-ui">Pay the balance</b> on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, <b class="gd-ui">Booking updated</b>, with the new car and the money.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">The booking&#39;s history and the audit log keep who changed it, from which car, to which car and why.</div></li></ol></div><p class="gd-p">Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use <b class="gd-ui">Swap car</b> instead. A booking that changed cars shows <b class="gd-ui">Cars on this booking</b> on Overview: each car with its dates, its days and its share of the rental, and the one deposit for all of them. The rental and each owner&#39;s share are split by those days.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-accident-card-of-a-booking" data-gd-task><h2 class="gd-h2">The accident card of a booking</h2><p class="gd-p">Every booking from confirmation to the return shows its <b class="gd-ui">Accident card</b>: the steps after an accident and the coverage this booking uses.</p><ul class="gd-ul"><li>OPCF 27: the renter&#39;s own insurer and policy number, from the proof they uploaded.</li><li>Credit card coverage: the card and its coverage provider, from their proof.</li><li>Protection Plan: the provider, the policy number and the claims phone from Settings &gt; Program (Tolls and damage), with the renter&#39;s plan reference.</li></ul><p class="gd-p">Press <b class="gd-ui">Print the card</b> for the printable card. The renter has the same card on their booking. It never shows the fleet policy.</p></section><section class="gd-task" id="requests-offers-and-bookings-close-ended-trips" data-gd-task><h2 class="gd-h2">Close ended trips</h2><p class="gd-p">A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.</p><p class="gd-p"><b class="gd-ui">Bookings</b> shows a banner when trips have ended and are not closed; <b class="gd-ui">Close ended trips</b> lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tick one or several, then <b class="gd-ui">Mark them</b>: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the deposit: <b class="gd-ui">Deduct the balance owed</b>, <b class="gd-ui">Deduct the late fee</b>, or <b class="gd-ui">Release in full</b>. A card hold that has expired is marked settled at once (released by expiry: no money moves).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">If no deposit was taken, an Admin fills <b class="gd-ui">Admin: deposit not taken, waive it because</b> (the same field is in Record a past trip).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Nothing is released by itself: the decision waits under <b class="gd-ui">Deposit decisions waiting for an Admin</b>, and an Admin presses <b class="gd-ui">Release</b> (or <b class="gd-ui">Release now (tolls window)</b>).</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-return-charges-2" data-gd-task><h2 class="gd-h2">Return charges</h2><p class="gd-p">A late return is charged per started extra day at the booking&#39;s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking&#39;s <b class="gd-ui">Money</b> tab, each renter line not on a statement yet has <b class="gd-ui">Change amount</b> (lower) and <b class="gd-ui">Waive</b>, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has <b class="gd-ui">Mark settled (released by expiry)</b>.</p></section><section class="gd-task" id="requests-offers-and-bookings-switching-a-booking-to-the-protection-plan-release-43" data-gd-task><h2 class="gd-h2">Switching a booking to the Protection Plan (release 43)</h2><p class="gd-p"><b class="gd-ui">Change protection</b> &gt; <b class="gd-ui">Protection Plan</b> uses the car&#39;s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-protection-plan-priced-from-rentalcover-release-35" data-gd-task><h2 class="gd-h2">The Protection Plan priced from RentalCover (release 35)</h2><p class="gd-p">The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b> changes it). The request form asks for the quote once the renter&#39;s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.</p><p class="gd-p">The plan is offered for a car worth up to $90,000. RentalCover pays up to $50,000 an incident. An exotic car needs a Black Book value or your value. The value used: your override under <b class="gd-ui">Value for the Protection Plan</b> on the car&#39;s page when set, else the car&#39;s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (<b class="gd-ui">Refresh the AI estimate</b> asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.</p></section><section class="gd-task" id="requests-offers-and-bookings-extensions-at-the-all-in-price-a-day-release-35" data-gd-task><h2 class="gd-h2">Extensions at the all-in price a day (release 35)</h2><p class="gd-p">An extension costs what the renter already pays, averaged per day: the booking&#39;s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Where</th><th scope="col">What happens</th></tr></thead><tbody><tr><td>The renter&#39;s <b class="gd-ui">Extend</b> page</td><td>Each option shows the total and the price a day before paying</td></tr><tr><td><b class="gd-ui">Edit</b> on a confirmed or on-trip booking, made longer</td><td>The booking&#39;s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference</td></tr><tr><td>The next period of a long rental</td><td>Keeps the rate of the booked period (the rental a day, per-trip fees scaled)</td></tr><tr><td>An insurer-billed booking</td><td>Priced as before</td></tr></tbody></table></div><p class="gd-p">The extension is one line on the booking, &quot;Extension: 3 days at $104.19/day (all-in)&quot;, HST included. Its HST is the booking&#39;s own share of HST, so invoices and the books never add HST on top. Type a rental charge in <b class="gd-ui">Edit</b> to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-fixed-amount-per-payment-release-35" data-gd-task><h2 class="gd-h2">A fixed amount per payment (release 35)</h2><p class="gd-p">On a weekly, every 2 weeks or monthly plan, an Admin can set <b class="gd-ui">Fixed amount per payment</b> in <b class="gd-ui">Change the plan</b>. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).</p></section><section class="gd-task" id="requests-offers-and-bookings-a-payment-plan-s-first-payment-confirms-the-booking-release-" data-gd-task><h2 class="gd-h2">A payment plan&#39;s first payment confirms the booking (release 48)</h2><p class="gd-p">On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-the-car-of-a-booking-partly-paid-release-48" data-gd-task><h2 class="gd-h2">Change the car of a booking partly paid (release 48)</h2><p class="gd-p">A booking waiting for payment that already has a payment can be changed with <b class="gd-ui">Edit</b> on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking&#39;s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Claude&#39;s connector does the same with <span class="gd-url">change_booking</span>, and lets a main driver keep a licence from outside Ontario on one booking with <span class="gd-url">licence_let_go</span> (your <b class="gd-ui">Let it go</b>, with the reason). Both show a preview first.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-the-request-as-sent-and-every-offer-release-35" data-gd-task><h2 class="gd-h2">The request as sent and every offer (release 35)</h2><p class="gd-p">On a request or a booking, <b class="gd-ui">Original request, as the renter sent it</b> shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. <b class="gd-ui">Offer history</b> lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">To go back to an old version, press <b class="gd-ui">Revert to this offer</b> on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the price, then send it in step 3. Nothing changes until you send.</div></li></ol></div><p class="gd-p">The <b class="gd-ui">Coverage</b> line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.</p></section><section class="gd-task" id="requests-offers-and-bookings-send-an-offer-in-three-steps-release-35" data-gd-task><h2 class="gd-h2">Send an offer in three steps (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Car and dates</b>: the renter, the dates, the car and where they pick it up and return it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Price</b>: filled in from the rate sheet with the checkout&#39;s fees and discounts. Change it only if you agreed another price.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Review and send</b>: what changed, the message and how the link goes.</div></li></ol></div><p class="gd-p">Rarely used options (billing an insurer, how it is paid, the calendar) are under <b class="gd-ui">More options</b>. Send waits while the price is being worked out again after a date change, and one tap sends once.</p></section><section class="gd-task" id="requests-offers-and-bookings-book-instantly-or-request-to-book-release-50" data-gd-task><h2 class="gd-h2">Book instantly or Request to book (release 50)</h2><p class="gd-p">Renters choose on the car page and in the booking form. <b class="gd-ui">Request to book</b> lands in your requests as always. <b class="gd-ui">Book instantly</b> (Rewards Gold renters: a complete profile and a verified ID make a renter Gold at once) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip <b class="gd-ui">Asked to book instantly</b> and the reason on hover: answer it first, with a pay link or an offer.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-owner-s-own-trip-instant-bookings-and-book-it-now-releas" data-gd-task><h2 class="gd-h2">The owner&#39;s own trip, instant bookings and Book it now (release 35)</h2><ul class="gd-ul"><li><b class="gd-ui">Owner booking ($0)</b>: the owner booked their own car. There is nothing to price or send; get the car ready.</li><li><b class="gd-ui">Instant (repeat renter)</b>: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter&#39;s instant booking away with <b class="gd-ui">Take instant booking away</b>, on the booking page or on the renter&#39;s page.</li><li><b class="gd-ui">Any car, any time</b> (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter&#39;s confirmed booking for it. The task closes when the request is answered.</li><li><b class="gd-ui">Book it now</b> pressed by staff waits for an Admin&#39;s one-tap approval.</li></ul></section><section class="gd-task" id="requests-offers-and-bookings-emergency-contact-files-and-rideshare-documents-release-35" data-gd-task><h2 class="gd-h2">Emergency contact, files and rideshare documents (release 35)</h2><p class="gd-p">The booking shows the renter&#39;s <b class="gd-ui">Emergency contact</b> when they gave one: call them when the renter cannot be reached. The <b class="gd-ui">Documents</b> tab of the booking has <b class="gd-ui">Photos and files</b>: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick <b class="gd-ui">Attach to</b> to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes <b class="gd-ui">rideshare documents</b> (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.</p></section><section class="gd-task" id="requests-offers-and-bookings-offers-coverage-delivery-and-fuel-releases-35-and-36" data-gd-task><h2 class="gd-h2">Offers, coverage, delivery and fuel (releases 35 and 36)</h2><ul class="gd-ul"><li>Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter&#39;s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.</li><li>Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.</li><li>Card coverage is checked against the car: the card, the car&#39;s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.</li><li>Delivery is priced by distance from the company&#39;s address (1571 The Queensway, Unit D, Toronto): a base, the kilometres included and a rate per km, all in Program settings; a car&#39;s own fee stays as an override.</li><li>The fuel line at the return is suggested from the car&#39;s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.</li><li>Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.</li><li>Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.</li><li>Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.</li><li>A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.</li></ul></section><section class="gd-task" id="requests-offers-and-bookings-check-in-and-check-out-on-one-screen-release-42" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen (release 42)</h2><p class="gd-p"><b class="gd-ui">Start the check-in (pickup)</b> and <b class="gd-ui">Start the check-out (return)</b> on the booking, and <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b> on the To do list, open the same screen field staff use, made for a phone held in one hand:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car&#39;s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos are one tap each: <b class="gd-ui">Take this photo</b> always shows the next angle.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The button at the bottom says what is still needed (for example &quot;Next: Odometer&quot;) and takes you to it. When everything is in, press <b class="gd-ui">Hand over the keys</b> or <b class="gd-ui">Complete the return</b>.</div></li></ol></div><p class="gd-p">Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.</p><p class="gd-p"><b class="gd-ui">Check in with photos already taken (from the gallery)</b> is still under the button, for a car that was photographed earlier.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside><p class="gd-p">On <b class="gd-ui">Close ended trips</b>, marking a trip returned late and choosing <b class="gd-ui">Deduct the late fee</b> is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-picked-up-deposit-pending-release-48" data-gd-task><h2 class="gd-h2">Picked up, deposit pending (release 48)</h2><p class="gd-p">Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or <b class="gd-ui">Deposit not taken: let the car go owing it</b> before the full check-in). The booking goes on rent and shows <b class="gd-ui">Deposit pending $X</b> beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do <b class="gd-ui">Deposit still owed</b> and an urgent alert, both opening the booking&#39;s Money tab. Taken, waived or the car back: it ends by itself. Program settings, <b class="gd-ui">A car out with the deposit owed: try the saved card each morning, then send the deposit link</b>, turns the morning tries off. From Claude&#39;s connector: record_handover with <span class="gd-url">deposit_pending: true</span> and <span class="gd-url">deposit_pending_reason</span>, previewed then confirmed.</p></section><section class="gd-task" id="requests-offers-and-bookings-long-term-rentals-paid-weekly" data-gd-task><h2 class="gd-h2">Long-term rentals paid weekly</h2><p class="gd-p">For a renter who keeps the car week after week and pays each week:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking (confirmed, or the car already out). On the Overview or Money tab, the <b class="gd-ui">Long-term, paid weekly</b> card: press <b class="gd-ui">Turn on</b>. If the car has another booking or a block after the return, the card names it: move that first.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each week, when the renter pays cash or e-Transfer, use <b class="gd-ui">Record a payment</b> for the rental as usual: the amount is the next week&#39;s price, and the return moves 7 days.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">48 hours before the return (Program settings, <b class="gd-ui">Long-term weekly rentals: hours before the return</b>), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">When the renter gives notice, press <b class="gd-ui">End rental on</b> and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Turn off</b> makes it a normal booking again: the car shows free after the current return.</div></li></ol></div><p class="gd-p">Claude&#39;s connector does the same: <span class="gd-url">change_booking</span> with <span class="gd-url">changes.rolling_weekly</span> true or false, and <span class="gd-url">changes.rolling_end_on</span> for the last day; <span class="gd-url">record_payment</span> records the week.</p></section><section class="gd-task" id="requests-offers-and-bookings-payments-by-e-transfer-or-cash-deposits-and-tips" data-gd-task><h2 class="gd-h2">Payments by e-Transfer or cash, deposits and tips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Record a payment</b>: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The deposit by e-Transfer or cash is doubled</b>: twice the car&#39;s deposit by default (Program settings). The Security deposit card shows both amounts (&quot;Credit card hold $300.00; e-Transfer or cash $600.00 (2x)&quot;), and the renter sees them on the offer and the pay page before paying.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Collect the deposit</b> &gt; Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says <b class="gd-ui">under, still owed $X</b> and <b class="gd-ui">Collect the $X still owed</b> takes the rest); more is held and given back with the deposit (<b class="gd-ui">over, to return $X</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Change the deposit</b> on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Voided a deposit by mistake?</b> After the void the deposit is <b class="gd-ui">Not collected</b> again everywhere (the header too): record it again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Tips</b>: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: <b class="gd-ui">Tips</b> &gt; <b class="gd-ui">Record a tip</b>. Half goes to the booking&#39;s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (<b class="gd-ui">All to ...</b>, <b class="gd-ui">Back to the usual split</b>). A tip is never part of the rental or the owner&#39;s share.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A greyed-out button says under it what to do first.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t"><b class="gd-ui">Documents</b> &gt; <b class="gd-ui">Approve</b> names what it approves (&quot;Approve the proof of coverage&quot;, &quot;Approve all 3: licence front, licence back and selfie&quot;). A booking with one driver reads <b class="gd-ui">No additional drivers</b> in the checklist, and <b class="gd-ui">Licence and selfie verified</b> ticks as soon as Documents shows every image approved.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t">Every tip, who got what and CarmaCars&#39; share: <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Tips</b>.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-possible-wrong-person-at-pickup" data-gd-task><h2 class="gd-h2">Possible wrong person at pickup</h2><p class="gd-p">At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A mismatch raises an urgent To do, <b class="gd-ui">Possible wrong person at pickup</b>, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Open <b class="gd-ui">Review the licence</b> on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press <b class="gd-ui">View</b> on each to compare them side by side.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On a rental covered by the renter&#39;s credit card, a card that is not in the renter&#39;s own name is also raised as <b class="gd-ui">Coverage problem at pickup</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-check-e-transfer-release-49" data-gd-task><h2 class="gd-h2">Check e-Transfer (release 49)</h2><p class="gd-p">Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses <b class="gd-ui">Renter sent an e-Transfer</b> on the booking&#39;s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, <b class="gd-ui">Confirm received</b> records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and <b class="gd-ui">Not received</b> sends it back to the rep with the reason. <b class="gd-ui">See the screenshot</b> opens the booking&#39;s Money tab. The connector&#39;s etransfer_check does the same, previewed then confirmed.</p></section><section class="gd-task" id="requests-offers-and-bookings-sample-car-requests-and-renter-notes-release-50" data-gd-task><h2 class="gd-h2">Sample-car requests and renter notes (release 50)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A request for a sample car (an example car on the site, not a real one) is in <b class="gd-ui">Requests and offers</b> with the other requests, marked <b class="gd-ui">Sample car: not a real car</b>, with up to three real cars free for the dates, the same class first. Press a car or <b class="gd-ui">Send an offer</b> to offer it with the renter&#39;s dates; <b class="gd-ui">Open the enquiry</b> opens the lead, where an outcome takes it off the queue.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Renters add notes to an open request from their account. The latest shows on the request&#39;s row; every note is on the booking under The request as sent, as <b class="gd-ui">Notes added</b>. You get an alert for each one.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Who referred you?</b> on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking&#39;s history says who the renter named.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Give to</b> on an extension and <b class="gd-ui">Reassign</b> list every salesperson, field staff with Sales included.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use <b class="gd-ui">Give to</b> to give one to a salesperson.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-no-card-processor-confirm-pay-later-or-a-car-already-out" data-gd-task><h2 class="gd-h2">No card processor: confirm pay later, or a car already out</h2><p class="gd-p">While card payments are off (Settings: <b class="gd-ui">Card payments</b>), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (<b class="gd-ui">Invoices: how to pay CarmaCars</b>), and no card button.</p><ul class="gd-ul"><li><b class="gd-ui">Confirm, pay later</b> (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.</li><li><b class="gd-ui">Car already out: record the pickup</b> (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter&#39;s incident card works at once.</li><li>Set the coverage as usual on the booking (<b class="gd-ui">Protection</b>): with <b class="gd-ui">Own insurance (OPCF 27)</b> the renter is asked to upload the policy and the OPCF 27.</li><li>A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet&#39;s To do asks to record the handover and the return, or a no-show.</li></ul></section>');
select app.guide_release_section('va', 'fleet', 'chapter', 'finance', 'You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.

## Schedule field jobs

Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking''s times and place, and put on a shift: the shift covering its time, or that day''s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. If an Admin chose one person for every job, that person gets it instead. You check and change them.

1. Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. "Made from the booking" marks the ones made by themselves; when the booking moves, they move too, unless you changed them.
2. Change a job with **To a shift** (another shift), **Assign** or **Reassign** (a field person on a shift that day when the day has shifts, or an Admin), **Move** (time and place) or **Cancel**.
3. Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press **Schedule**, the place filled in from the booking. On **Check-ins and check-outs**, **Unsorted photos** holds the photos taken with no booking chosen: tap them, choose the booking and press **Put on the booking**.
4. An Admin turns the automatic jobs or the assignment off in Settings > Program.

![](/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg "desktop; size: 1230 565; address: carmacars.ca/va/fleet; pins: 1 17.9 51.3")


### Shifts in your Google Calendar

On your **Profile** (and at the bottom of **Field jobs** for Fleet), **Add to my calendar** gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press **Add to my calendar**, then **Google Calendar** (or **Apple Calendar** or **Outlook**) and **Add** in Google. Google refreshes it every few hours on its own. **Regenerate link** stops the old link; **Turn off** stops it.

## Shifts and who gets a job

Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.

1. On **Field jobs**, **Shifts, next seven days** shows each day and how many people are on a shift, and each shift its jobs (**Jobs on it**). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.
2. Need more? Press **Publish shifts**: the first day''s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.
3. **Add a person** puts someone on a shift and **Remove** takes them off. A person who has not passed the academy cannot take shifts or be given a job.
4. A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.
5. Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking''s real time; the renter''s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.
6. **Unassign** takes a job off its person and its shift; tick **Tell them** only if they should know. The Admins can be given a job too (no shift needed).

## Missing check-ins and check-outs

1. **Missing check-in and check-out** on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.
2. Press **Give to field staff** and choose the person: they add the photos and readings from their Today page.

## Fleet map

**Field jobs** > **Fleet map**, the same as the Admin''s, in tabs: **Cars** (the map and each car''s state, Late in red), **Alerts**, **Trips** and **Events**. Every staff member sees the cars'' positions: customer service, Sales and Finance open the same map from **Find a car** (**Car map**), read only, and field staff under **Map**. Every car page and booking page shows **Where the car is**: moving or parked, when it last reported and **Open on the map**, or **No tracker yet**. Only Admins and fleet staff press **Seen** on an alert. Each owner sees where their own cars are, never the renter or the booking.

1. Press a car for its card: the booking and renter, due-back time, last report, odometer, fuel, tracker battery and the trip under way.
2. An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press **Seen**.
3. A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.

## Field hours

Field staff clock in and out on their phones. You see who is clocked in and every shift of the monthly pay period, and you fix what they cannot.

1. Open **Field hours**. **Clocked in now** lists who is on, since when. **Earlier period** and **Later period** move between pay periods.
2. Someone forgot to clock out: press **Clock out for them**, set the time they finished and write the reason.
3. Someone forgot to clock in, or a time is wrong: **Add hours** enters a shift, **Change** fixes one and **Remove** takes one out. Each needs a reason; the change is kept in a log with what it was before.
4. Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.

### Where they clocked in
The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.

## Daily checks

Twice a day: the opening check by 9:00 and the closing check by 18:00.

1. Open **Daily checks** and choose **Opening check** or **Closing check**.
2. Each line shows what was found. Tick OK, or Problem with a note.
3. Press **Save the opening check** (or **Save the closing check**). You can save it again.

![](/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg "desktop; size: 1230 820; address: carmacars.ca/va/checks; pins: 1 6.5 15.4, 2 44.7 42.0, 3 64.2 94.0")

## Check a car out or in

Fleet, Sales and Customer service check cars out and in from the booking.

1. On a confirmed booking press **Check in (pickup)**; on a booking on rent, **Check out (return)**. Today lists the ones due, each with its button.
2. The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.
3. Afterwards press **Photo report**: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with **Waive** and a reason.

## Check in or out for a field person

A field person sends you the photos and the selfie (for example on WhatsApp). You enter the check-in (pickup) or check-out (return) for them, and they keep the credit.

1. Open the booking. Under **Check-in, check-out and signing** open **Check in with photos already taken** (pickup) or **Check out with photos already taken** (return).
2. Under **Entering this for a field person** pick their name. The list shows active field staff only.
3. Upload the photos, the dashboard photo and the selfie they sent. Confirm or type the odometer and the fuel. Set the time the car was handed over or returned.
4. Press **Check in on one screen** or **Check out on one screen**. The report shows the field person as the one who did it and you as the one who entered it; they get a notice.
5. The usual gates still apply: the deposit, the renter''s signature on the check-in report and the tracker. Only an Admin can go past the deposit or the signature, with a reason. A job assigned to another field person cannot be entered for someone else: reassign it first.

## Photo reviews after a return

After each return, the field photo set waits under **Photo reviews**. Compare it with the pickup set. Press **Review done**, or **Ask for a re-shoot** if a photo is missing or unclear.

## Similar cars

A possible duplicate never keeps a car off the site: it shows on the car''s checklist until you decide. Only Same car takes it off.

1. Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.
2. Compare the permit, the plate and the photos.
3. Press **Not a duplicate** with a note when they are different cars, or **Same car** when they are.

![](/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg "desktop; size: 1230 460; address: carmacars.ca/va/similar-cars; pins: 1 23.6 30.4, 3 94.8 30.4")

## Rates and kilometres

From a listing, press **The car and its rates**, or open the car from Field jobs and its **Rates & fees** tab.

1. Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.
2. Keep **Use the defaults** for the kilometres, or choose **Custom for this car**.
3. Check What renters pay under the fields, then press **Save the rates**. Rates, kilometres and deposit save together.
4. **Price limits**, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.

## Listings and covering plates

1. Open **Listings**. A draft waiting shows Needs review. Open it.
2. The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.

![](/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg "desktop; size: 1230 340; address: carmacars.ca/va/listings; pins: 1 54.5 49.1")

3. The listing''s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. **Undo** on a photo takes an automatic decision back. To cover one yourself, press **Cover the plate**: the editor opens under the photo; **Suggest the plate** asks for the box. A photo filed under the wrong shot: **Remove** under it on the Photos card, then take the right one.
4. Drag over a plate to draw a box; drag a box to move it, its corner to resize it.
5. Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then **Save the covered photo**.
6. No plate in the shot? **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg "phone; size: 390 776; pins: 3 52.6 78.9, 4 50.0 43.8, 5 61.5 62.1, 6 43.1 92.3")

A car whose page starts with an inside photo: open the car, then the **Listing** tab. Under **What each photo shows**, choose the view each photo shows. The side and front views come first.

> Watch out: The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.

## Missing angles and short videos

On a listing, below First photo (Sales: in the Marketplace kit of the car).

1. A required angle with no photo? Fleet and Sales press **Make** and the angle (for example **Make Rear**): the image model makes the view from the car''s photos, within its free daily use. Check it is the same car, then **Approve** or **Reject**.
2. Press **Make a short video** for a 9:16 video of the car''s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then **Download** it or schedule it on your Marketing page (Scheduled posts).

> Watch out: An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.

## Publish now

Customer service and fleet publish a car themselves; nothing has to be finished first.

1. Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press **Publish now**. With no rates yet it uses the suggested rates (similar cars, else the class defaults).
2. What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.
3. New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.

> Tip: A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.

## Calendar sync with Turo and other platforms

**Fleet** > **Cars** > **Calendar sync**: a car listed on Turo or Getaround must never be booked twice.

1. Turo has no calendar link: Turo''s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.
2. An email the reader cannot place waits as "Which car is this?": press **Which car is this?** and press the right car (best guesses first). It is remembered for that car''s next emails. If the dates or trip number are missing: **Add as a Turo trip** (choose the car, check the dates) or **Dismiss**. A trip whose email did not come: **Add a Turo trip** on the car.
3. Each Turo trip shows the guest''s name and phone when Turo''s email includes them. Contact a Turo guest only about their trip, never with promotions.
4. Turo cannot read our calendar: under "Block on Turo", block each CarmaCars booking on the car''s Turo calendar, then press **Done on Turo**. Dates that changed or a booking cancelled here show the dates to free on Turo.
5. Getaround, Google Calendar or another platform with a calendar (iCal) link: open **Add a calendar link**, choose the platform, paste it and press **Add the link**. Copy the car''s CarmaCars link for that platform with **Copy** and paste it into the platform''s calendar import.
6. A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.

### Add the photos and readings
A pickup or return recorded with the details later gives Fleet the task **Add the photos and readings for CC-...**. Open the booking and press **Add the check-in (or check-out) photos and readings**: the usual checklist opens without the ready check or the renter''s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.

## Bookings now

**Rentals** > **Bookings** opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as **Out (pickup not recorded)** left without a check-in: press **Mark picked up**, then add the photos, km and fuel from the task. A car overdue or due back today has **Returned** (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.

### The renter says the car is back

An urgent To do "The renter says the car is back" means the renter pressed **I''ve returned the car** on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter''s photos), then press **Confirm** (correct the odometer, fuel or time first if needed; the trip is completed) or **Deny** with the reason (the renter is told and the notices start again).

**Start a listing** takes the VIN from the car: **Scan the barcode** in the door frame or under the windshield, or **Photo of the VIN**.

**Add photos** on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with **Extra outside photos** or **Extra inside and detail photos**; drag the extras into their order in the review and press **Save the order**. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo''s edge is cut off by itself. **Cover the plate** opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press **Frame the outside photos again** (then check the plates again). A bad cut-out (a mirror missing, background left): press **Edit the cut-out**, erase or restore with the brush, move or size the car on the studio, then **Save as a new version**. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick **Use original colours** under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model''s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press **Apply showroom to this car**; **Listings** > **Apply showroom to every car** does every car. Under a photo, **Redo** makes it again and **Back to the original** puts back the version before. **Marketing photos** on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or **Mix: a different scene on each photo**, then **Make the marketing set**); the website''s photos stay as they are. **First photo** on a listing chooses what shows first on the site and in the Marketplace kit: **Plain car**, **With a model** (the image model''s car-show photo, a fully clothed adult model beside the car) or **Flyer** (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.
## One screen, many photos (release 28)

**Import photos from a Google Drive link** on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. **Listings** > **Import photos from Drive** reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.

Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter''s own photos join the same report; each photo shows who took it. On a car''s page, record **Pickup from owner** and **Return to owner** with photos: the owner sees them.

## Repair costs on a car

On a car''s page, **Kickbacks and repairs** lists its repair costs and the kickbacks partners paid on it. **Add a repair cost**: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.

## Parts for a car in a claim

Every claim has a parts list. **Our claims** > **Parts to find** lists every open claim, the ones with parts still to find first.

1. Open **Our claims** and the claim, then **Add parts**: write one part on each line.
2. Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. **Edit** a part to add its part number (searches get exact) or how many you need.
3. **Message to a supplier** holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.
4. Press **Add a quote** for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press **Choose** on the one to buy.
5. An Admin buys the part and marks it ordered. When it arrives, press **Mark received**.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Incident cards (release 34)
**Cars**, then **Incident cards**, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car''s page, **Incident card** prints that car; on the list, **Print all cars** prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.

## Government forms (release 35)
The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change.

## Odometer and fuel at every check-in and check-out

Every check-in and check-out on one screen asks for two photos besides the others:

1. **Photo of the dashboard**: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, "Odometer 45,210 km, fuel 3/4: correct?". Press **Yes, correct**, or **No, I will type it** and type the odometer and pick the fuel in eighths.
2. **Selfie in front of the car**: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.

At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking''s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car''s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.

## Change the car of a confirmed booking

A car with a problem before pickup? On the booking, press **Change the car**, choose a car free for the dates and say why. The price comes from the new car''s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.

## An accident reported by a renter

A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.
## Payments and calls (release 35)
Fleet takes payments on a booking''s **Money** tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.

Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and **Field jobs** > **Calls and texts** is your inbox. A car late back has **Returning now** on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.

The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change. The owner signs each form on screen: the page shows **Owner''s signature** beside the form (who, when, the version) and **Download the print-ready form** has no signature on it. A value changed after signing shows **Changed since signed** and the owner is asked to sign again.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Field jobs** > **Close ended trips**: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press **Close**. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has **Mark settled (released by expiry)**.

## The primary photo (release 43)

The first photo of a car is always its front exterior. When a car shows the flag **Primary photo is not exterior** on the Vehicles list, its best outside photo is not on the site yet: add or approve one. **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked **AI generated**. A photo the check refuses three times stays off the site, flagged. Fleet also has the **Photo standard** card on Listings: each car''s photos at the standard, AI angles, flagged photos and last run, with **Redo this car now** and **Redo every car**. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.

## Field applicant calls (release 35)

Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. **Field applicant calls** on your home page lists the six slots and who took each one.

## Value and fuel on the car page (release 35)

**Cars** > the car > **Overview** > **Value and fuel**:

- **Canadian Black Book value** (with the date checked) or an **Estimated value (when no Black Book)**: renters on credit card coverage are checked against it. With neither, they go to staff review.
- **Tank (litres)** and **Fuel grade** (regular, premium or diesel; empty uses the class), or **Battery (kWh)** for an electric car. Empty uses the default in Program settings.

Press **Save**. Customer service sees the card; only Fleet and an Admin change it.

## Shifts, delivery and fuel (release 35)

- The shift board shows each field person''s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.
- You can approve new staff at the fourth onboarding step, or reject with a reason.
- Delivery is priced by distance from 1571 The Queensway, Unit D; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.
- An Admin can delete a car that has only test bookings; a car with a real booking stays.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Every view generated from the car''s photos (release 47)

Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car''s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car''s record. On **Photo standard**, **Generated set** shows each car''s views made out of nine; **Redo this car now** makes them again.

## Picked up, deposit pending (release 48)
When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open **Let the car go with the deposit owed**, say why, and go on with the check-in. On a booking, **Record the pickup now** has the box **Deposit not taken yet: let the car go owing it, because**, and the check-in panel has **Deposit not taken: let the car go owing it**. The booking then shows **Deposit pending $X** everywhere. Each morning the renter''s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.

## Studio renders (release 48)

- Every car''s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.
- Renders go live by themselves. You get "Studio photos live" in your next digest: check the colour, wheels and trim, and that the side profile faces left.
- Something is off: open the car, **Studio photos**, then **Make again** or **Take off the site**.
- To render every published car now: **Listings**, **Photo standard**, **Render every published car**.
## Evidence for every fee (release 48)

Every fee is charged only with its evidence. On a booking''s Money tab, **Evidence for every fee** lists each fee with what it needs, what was found by itself and what is missing.

1. A fee that Needs evidence has a To do in the Fleet queue (titled "Field:" when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.
2. Press **Attach evidence** on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.
3. After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.
4. **Add a return charge**: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter''s). Add each actual cost with its receipt.

## Tracker events and pound flags (release 48)

On the **Fleet map**, below the map and the alerts. It shows once an Admin has turned Tracker events on.

**Tracker events** lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car''s owner are told by themselves; you do not need to message them about the event itself.

- A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses **Charge**; you do not.
- Harsh driving and a speed over the alert level are a heads-up only.
- A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.

**A car that leaves Ontario or Canada**: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.

**Pound flags**: a car parked at a known pound.

1. You get an urgent To do and alert. Open **Pound flags**: the lot''s phone and hours are on the row.
2. Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.
3. Press **Record the path** and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), **Recovered, nothing to charge**, or **Not a pound**. Write what happened in a sentence.

> Tip: Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.

**Pound lots** are listed below, read only. Tell an Admin when a lot''s phone or hours are wrong, or a pound is missing.

## One look: studio renders only (release 50)

Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos'' angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car''s record. **Photo standard** > **Studio grid** shows every car''s views side by side with **Live**, **Gate refused** or **Flagged** and why.

## Sign first, then cars

An owner''s cars move only once the owner has signed their agreement and each car''s Schedule A entry. On the owner''s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car''s tier and plate.

A confirmed booking whose pickup was never recorded shows as "Pickup not recorded, car presumed out": record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.

## Check-in visits (release 50)

A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.

1. Open **Checks** > **Check-in visits**. **Booked** comes first, then **Due**, **Overdue** (soft: a friendly call is fine) and **Done**. You get an email and a notice when a renter picks a time, and the morning of a visit.
2. Press **Do the visit**: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.
3. Press **Save the visit**. The reading and the tread go into the car''s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.
4. **Book a time for the renter** picks an office slot for them; **Skip this month** needs the reason; **Start a visit now** is for a renter who drops by.

On the booking page, **Check-in visits** shows the next one and turns them on for any rental, off for this one, or back to the rule.


## Log an expense from the receipt

**Maintenance** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose **My own money (pay me back)** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Ownership documents in bulk

**Fleet** > **Cars** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Add old photos
**Add old photos** (a tab beside **Check-in visits**: Fleet under **Checks**, customer service under its **Check-in visits** link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (`old_photos_days`), searchable by plate, car, renter or number. Choose **Check-in** or **Check-out** and pick many photos at once; they upload in the background and resume after a bad signal. **A pile of photos** groups a pile by the time each was taken (`old_photos_group_minutes`), reads the plate where it can, and suggests the check-in or check-out within `old_photos_match_hours` of it; one tap confirms a group. The photos show on the booking''s photo report as "added later by" the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.


> Tip: Every car list has a search box (make, model, year, plate or car ID) and a **Whose car** choice: company cars, one partner (01 Motors, Sauga City) or one owner.', 'Fleet', 'Field jobs, daily checks, photo reviews, similar cars and listings.',
  'You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.

## Schedule field jobs

Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking''s times and place, and put on a shift: the shift covering its time, or that day''s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. If an Admin chose one person for every job, that person gets it instead. You check and change them.

1. Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. "Made from the booking" marks the ones made by themselves; when the booking moves, they move too, unless you changed them.
2. Change a job with **To a shift** (another shift), **Assign** or **Reassign** (a field person on a shift that day when the day has shifts, or an Admin), **Move** (time and place) or **Cancel**.
3. Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press **Schedule**, the place filled in from the booking. On **Check-ins and check-outs**, **Unsorted photos** holds the photos taken with no booking chosen: tap them, choose the booking and press **Put on the booking**.
4. An Admin turns the automatic jobs or the assignment off in Settings > Program.

![](/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg "desktop; size: 1230 565; address: carmacars.ca/va/fleet; pins: 1 17.9 51.3")


### Shifts in your Google Calendar

On your **Profile** (and at the bottom of **Field jobs** for Fleet), **Add to my calendar** gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press **Add to my calendar**, then **Google Calendar** (or **Apple Calendar** or **Outlook**) and **Add** in Google. Google refreshes it every few hours on its own. **Regenerate link** stops the old link; **Turn off** stops it.

## Shifts and who gets a job

Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.

1. On **Field jobs**, **Shifts, next seven days** shows each day and how many people are on a shift, and each shift its jobs (**Jobs on it**). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.
2. Need more? Press **Publish shifts**: the first day''s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.
3. **Add a person** puts someone on a shift and **Remove** takes them off. A person who has not passed the academy cannot take shifts or be given a job.
4. A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.
5. Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking''s real time; the renter''s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.
6. **Unassign** takes a job off its person and its shift; tick **Tell them** only if they should know. The Admins can be given a job too (no shift needed).

## Missing check-ins and check-outs

1. **Missing check-in and check-out** on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.
2. Press **Give to field staff** and choose the person: they add the photos and readings from their Today page.

## Fleet map

**Field jobs** > **Fleet map**, the same as the Admin''s, in tabs: **Cars** (the map and each car''s state, Late in red), **Alerts**, **Trips** and **Events**. Every staff member sees the cars'' positions: customer service, Sales and Finance open the same map from **Find a car** (**Car map**), read only, and field staff under **Map**. Every car page and booking page shows **Where the car is**: moving or parked, when it last reported and **Open on the map**, or **No tracker yet**. Only Admins and fleet staff press **Seen** on an alert. Each owner sees where their own cars are, never the renter or the booking.

1. Press a car for its card: the booking and renter, due-back time, last report, odometer, fuel, tracker battery and the trip under way.
2. An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press **Seen**.
3. A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.

## Field hours

Field staff clock in and out on their phones. You see who is clocked in and every shift of the monthly pay period, and you fix what they cannot.

1. Open **Field hours**. **Clocked in now** lists who is on, since when. **Earlier period** and **Later period** move between pay periods.
2. Someone forgot to clock out: press **Clock out for them**, set the time they finished and write the reason.
3. Someone forgot to clock in, or a time is wrong: **Add hours** enters a shift, **Change** fixes one and **Remove** takes one out. Each needs a reason; the change is kept in a log with what it was before.
4. Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.

### Where they clocked in
The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.

## Daily checks

Twice a day: the opening check by 9:00 and the closing check by 18:00.

1. Open **Daily checks** and choose **Opening check** or **Closing check**.
2. Each line shows what was found. Tick OK, or Problem with a note.
3. Press **Save the opening check** (or **Save the closing check**). You can save it again.

![](/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg "desktop; size: 1230 820; address: carmacars.ca/va/checks; pins: 1 6.5 15.4, 2 44.7 42.0, 3 64.2 94.0")

## Check a car out or in

Fleet, Sales and Customer service check cars out and in from the booking.

1. On a confirmed booking press **Check in (pickup)**; on a booking on rent, **Check out (return)**. Today lists the ones due, each with its button.
2. The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.
3. Afterwards press **Photo report**: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with **Waive** and a reason. A reading missing after the return? Fleet and Finance press **Correct the readings** on the photo report and type what the dashboard photo shows. The km and fuel are then billed by themselves.

## Check in or out for a field person

A field person sends you the photos and the selfie (for example on WhatsApp). You enter the check-in (pickup) or check-out (return) for them, and they keep the credit.

1. Open the booking. Under **Check-in, check-out and signing** open **Check in with photos already taken** (pickup) or **Check out with photos already taken** (return).
2. Under **Entering this for a field person** pick their name. The list shows active field staff only.
3. Upload the photos, the dashboard photo and the selfie they sent. Confirm or type the odometer and the fuel. Set the time the car was handed over or returned.
4. Press **Check in on one screen** or **Check out on one screen**. The report shows the field person as the one who did it and you as the one who entered it; they get a notice.
5. The usual gates still apply: the deposit, the renter''s signature on the check-in report and the tracker. Only an Admin can go past the deposit or the signature, with a reason. A job assigned to another field person cannot be entered for someone else: reassign it first.

## Photo reviews after a return

After each return, the field photo set waits under **Photo reviews**. Compare it with the pickup set. Press **Review done**, or **Ask for a re-shoot** if a photo is missing or unclear.

## Similar cars

A possible duplicate never keeps a car off the site: it shows on the car''s checklist until you decide. Only Same car takes it off.

1. Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.
2. Compare the permit, the plate and the photos.
3. Press **Not a duplicate** with a note when they are different cars, or **Same car** when they are.

![](/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg "desktop; size: 1230 460; address: carmacars.ca/va/similar-cars; pins: 1 23.6 30.4, 3 94.8 30.4")

## Rates and kilometres

From a listing, press **The car and its rates**, or open the car from Field jobs and its **Rates & fees** tab.

1. Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.
2. Keep **Use the defaults** for the kilometres, or choose **Custom for this car**.
3. Check What renters pay under the fields, then press **Save the rates**. Rates, kilometres and deposit save together.
4. **Price limits**, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.

## Listings and covering plates

1. Open **Listings**. A draft waiting shows Needs review. Open it.
2. The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.

![](/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg "desktop; size: 1230 340; address: carmacars.ca/va/listings; pins: 1 54.5 49.1")

3. The listing''s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. **Undo** on a photo takes an automatic decision back. To cover one yourself, press **Cover the plate**: the editor opens under the photo; **Suggest the plate** asks for the box. A photo filed under the wrong shot: **Remove** under it on the Photos card, then take the right one.
4. Drag over a plate to draw a box; drag a box to move it, its corner to resize it.
5. Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then **Save the covered photo**.
6. No plate in the shot? **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg "phone; size: 390 776; pins: 3 52.6 78.9, 4 50.0 43.8, 5 61.5 62.1, 6 43.1 92.3")

A car whose page starts with an inside photo: open the car, then the **Listing** tab. Under **What each photo shows**, choose the view each photo shows. The side and front views come first.

> Watch out: The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.

## Missing angles and short videos

On a listing, below First photo (Sales: in the Marketplace kit of the car).

1. A required angle with no photo? Fleet and Sales press **Make** and the angle (for example **Make Rear**): the image model makes the view from the car''s photos, within its free daily use. Check it is the same car, then **Approve** or **Reject**.
2. Press **Make a short video** for a 9:16 video of the car''s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then **Download** it or schedule it on your Marketing page (Scheduled posts).

> Watch out: An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.

## Publish now

Customer service and fleet publish a car themselves; nothing has to be finished first.

1. Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press **Publish now**. With no rates yet it uses the suggested rates (similar cars, else the class defaults).
2. What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.
3. New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.

> Tip: A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.

## Calendar sync with Turo and other platforms

**Fleet** > **Cars** > **Calendar sync**: a car listed on Turo or Getaround must never be booked twice.

1. Turo has no calendar link: Turo''s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.
2. An email the reader cannot place waits as "Which car is this?": press **Which car is this?** and press the right car (best guesses first). It is remembered for that car''s next emails. If the dates or trip number are missing: **Add as a Turo trip** (choose the car, check the dates) or **Dismiss**. A trip whose email did not come: **Add a Turo trip** on the car.
3. Each Turo trip shows the guest''s name and phone when Turo''s email includes them. Contact a Turo guest only about their trip, never with promotions.
4. Turo cannot read our calendar: under "Block on Turo", block each CarmaCars booking on the car''s Turo calendar, then press **Done on Turo**. Dates that changed or a booking cancelled here show the dates to free on Turo.
5. Getaround, Google Calendar or another platform with a calendar (iCal) link: open **Add a calendar link**, choose the platform, paste it and press **Add the link**. Copy the car''s CarmaCars link for that platform with **Copy** and paste it into the platform''s calendar import.
6. A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.

### Add the photos and readings
A pickup or return recorded with the details later gives Fleet the task **Add the photos and readings for CC-...**. Open the booking and press **Add the check-in (or check-out) photos and readings**: the usual checklist opens without the ready check or the renter''s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.

## Bookings now

**Rentals** > **Bookings** opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as **Out (pickup not recorded)** left without a check-in: press **Mark picked up**, then add the photos, km and fuel from the task. A car overdue or due back today has **Returned** (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.

### The renter says the car is back

An urgent To do "The renter says the car is back" means the renter pressed **I''ve returned the car** on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter''s photos), then press **Confirm** (correct the odometer, fuel or time first if needed; the trip is completed) or **Deny** with the reason (the renter is told and the notices start again).

**Start a listing** takes the VIN from the car: **Scan the barcode** in the door frame or under the windshield, or **Photo of the VIN**.

**Add photos** on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with **Extra outside photos** or **Extra inside and detail photos**; drag the extras into their order in the review and press **Save the order**. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo''s edge is cut off by itself. **Cover the plate** opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press **Frame the outside photos again** (then check the plates again). A bad cut-out (a mirror missing, background left): press **Edit the cut-out**, erase or restore with the brush, move or size the car on the studio, then **Save as a new version**. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick **Use original colours** under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model''s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press **Apply showroom to this car**; **Listings** > **Apply showroom to every car** does every car. Under a photo, **Redo** makes it again and **Back to the original** puts back the version before. **Marketing photos** on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or **Mix: a different scene on each photo**, then **Make the marketing set**); the website''s photos stay as they are. **First photo** on a listing chooses what shows first on the site and in the Marketplace kit: **Plain car**, **With a model** (the image model''s car-show photo, a fully clothed adult model beside the car) or **Flyer** (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.
## One screen, many photos (release 28)

**Import photos from a Google Drive link** on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. **Listings** > **Import photos from Drive** reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.

Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter''s own photos join the same report; each photo shows who took it. On a car''s page, record **Pickup from owner** and **Return to owner** with photos: the owner sees them.

## Repair costs on a car

On a car''s page, **Kickbacks and repairs** lists its repair costs and the kickbacks partners paid on it. **Add a repair cost**: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.

## Parts for a car in a claim

Every claim has a parts list. **Our claims** > **Parts to find** lists every open claim, the ones with parts still to find first.

1. Open **Our claims** and the claim, then **Add parts**: write one part on each line.
2. Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. **Edit** a part to add its part number (searches get exact) or how many you need.
3. **Message to a supplier** holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.
4. Press **Add a quote** for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press **Choose** on the one to buy.
5. An Admin buys the part and marks it ordered. When it arrives, press **Mark received**.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Incident cards (release 34)
**Cars**, then **Incident cards**, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car''s page, **Incident card** prints that car; on the list, **Print all cars** prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.

## Government forms (release 35)
The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change.

## Odometer and fuel at every check-in and check-out

Every check-in and check-out on one screen asks for two photos besides the others:

1. **Photo of the dashboard**: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, "Odometer 45,210 km, fuel 3/4: correct?". Press **Yes, correct**, or **No, I will type it** and type the odometer and pick the fuel in eighths.
2. **Selfie in front of the car**: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.

At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking''s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car''s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.

## Change the car of a confirmed booking

A car with a problem before pickup? On the booking, press **Change the car**, choose a car free for the dates and say why. The price comes from the new car''s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.

## An accident reported by a renter

A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.
## Payments and calls (release 35)
Fleet takes payments on a booking''s **Money** tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.

Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and **Field jobs** > **Calls and texts** is your inbox. A car late back has **Returning now** on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.

The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change. The owner signs each form on screen: the page shows **Owner''s signature** beside the form (who, when, the version) and **Download the print-ready form** has no signature on it. A value changed after signing shows **Changed since signed** and the owner is asked to sign again.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Field jobs** > **Close ended trips**: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press **Close**. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has **Mark settled (released by expiry)**.

## The primary photo (release 43)

The first photo of a car is always its front exterior. When a car shows the flag **Primary photo is not exterior** on the Vehicles list, its best outside photo is not on the site yet: add or approve one. **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked **AI generated**. A photo the check refuses three times stays off the site, flagged. Fleet also has the **Photo standard** card on Listings: each car''s photos at the standard, AI angles, flagged photos and last run, with **Redo this car now** and **Redo every car**. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.

## Field applicant calls (release 35)

Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. **Field applicant calls** on your home page lists the six slots and who took each one.

## Value and fuel on the car page (release 35)

**Cars** > the car > **Overview** > **Value and fuel**:

- **Canadian Black Book value** (with the date checked) or an **Estimated value (when no Black Book)**: renters on credit card coverage are checked against it. With neither, they go to staff review.
- **Tank (litres)** and **Fuel grade** (regular, premium or diesel; empty uses the class), or **Battery (kWh)** for an electric car. Empty uses the default in Program settings.

Press **Save**. Customer service sees the card; only Fleet and an Admin change it.

## Shifts, delivery and fuel (release 35)

- The shift board shows each field person''s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.
- You can approve new staff at the fourth onboarding step, or reject with a reason.
- Delivery is priced by distance from 1571 The Queensway, Unit D; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.
- An Admin can delete a car that has only test bookings; a car with a real booking stays.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Every view generated from the car''s photos (release 47)

Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car''s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car''s record. On **Photo standard**, **Generated set** shows each car''s views made out of nine; **Redo this car now** makes them again.

## Picked up, deposit pending (release 48)
When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open **Let the car go with the deposit owed**, say why, and go on with the check-in. On a booking, **Record the pickup now** has the box **Deposit not taken yet: let the car go owing it, because**, and the check-in panel has **Deposit not taken: let the car go owing it**. The booking then shows **Deposit pending $X** everywhere. Each morning the renter''s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.

## Studio renders (release 48)

- Every car''s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.
- Renders go live by themselves. You get "Studio photos live" in your next digest: check the colour, wheels and trim, and that the side profile faces left.
- Something is off: open the car, **Studio photos**, then **Make again** or **Take off the site**.
- To render every published car now: **Listings**, **Photo standard**, **Render every published car**.
## Evidence for every fee (release 48)

Every fee is charged only with its evidence. On a booking''s Money tab, **Evidence for every fee** lists each fee with what it needs, what was found by itself and what is missing.

1. A fee that Needs evidence has a To do in the Fleet queue (titled "Field:" when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.
2. Press **Attach evidence** on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.
3. After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.
4. **Add a return charge**: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter''s). Add each actual cost with its receipt.

## Tracker events and pound flags (release 48)

On the **Fleet map**, below the map and the alerts. It shows once an Admin has turned Tracker events on.

**Tracker events** lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car''s owner are told by themselves; you do not need to message them about the event itself.

- A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses **Charge**; you do not.
- Harsh driving and a speed over the alert level are a heads-up only.
- A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.

**A car that leaves Ontario or Canada**: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.

**Pound flags**: a car parked at a known pound.

1. You get an urgent To do and alert. Open **Pound flags**: the lot''s phone and hours are on the row.
2. Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.
3. Press **Record the path** and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), **Recovered, nothing to charge**, or **Not a pound**. Write what happened in a sentence.

> Tip: Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.

**Pound lots** are listed below, read only. Tell an Admin when a lot''s phone or hours are wrong, or a pound is missing.

## One look: studio renders only (release 50)

Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos'' angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car''s record. **Photo standard** > **Studio grid** shows every car''s views side by side with **Live**, **Gate refused** or **Flagged** and why.

## Sign first, then cars

An owner''s cars move only once the owner has signed their agreement and each car''s Schedule A entry. On the owner''s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car''s tier and plate.

A confirmed booking whose pickup was never recorded shows as "Pickup not recorded, car presumed out": record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.

## Check-in visits (release 50)

A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.

1. Open **Checks** > **Check-in visits**. **Booked** comes first, then **Due**, **Overdue** (soft: a friendly call is fine) and **Done**. You get an email and a notice when a renter picks a time, and the morning of a visit.
2. Press **Do the visit**: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.
3. Press **Save the visit**. The reading and the tread go into the car''s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.
4. **Book a time for the renter** picks an office slot for them; **Skip this month** needs the reason; **Start a visit now** is for a renter who drops by.

On the booking page, **Check-in visits** shows the next one and turns them on for any rental, off for this one, or back to the rule.


## Log an expense from the receipt

**Maintenance** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose **My own money (pay me back)** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Ownership documents in bulk

**Fleet** > **Cars** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Add old photos
**Add old photos** (a tab beside **Check-in visits**: Fleet under **Checks**, customer service under its **Check-in visits** link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (`old_photos_days`), searchable by plate, car, renter or number. Choose **Check-in** or **Check-out** and pick many photos at once; they upload in the background and resume after a bad signal. **A pile of photos** groups a pile by the time each was taken (`old_photos_group_minutes`), reads the plate where it can, and suggests the check-in or check-out within `old_photos_match_hours` of it; one tap confirms a group. The photos show on the booking''s photo report as "added later by" the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.


> Tip: Every car list has a search box (make, model, year, plate or car ID) and a **Whose car** choice: company cars, one partner (01 Motors, Sauga City) or one owner.',
  '<p class="gd-p">You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.</p><section class="gd-task" id="fleet-schedule-field-jobs" data-gd-task><h2 class="gd-h2">Schedule field jobs</h2><p class="gd-p">Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking&#39;s times and place, and put on a shift: the shift covering its time, or that day&#39;s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. If an Admin chose one person for every job, that person gets it instead. You check and change them.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. &quot;Made from the booking&quot; marks the ones made by themselves; when the booking moves, they move too, unless you changed them.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Change a job with <b class="gd-ui">To a shift</b> (another shift), <b class="gd-ui">Assign</b> or <b class="gd-ui">Reassign</b> (a field person on a shift that day when the day has shifts, or an Admin), <b class="gd-ui">Move</b> (time and place) or <b class="gd-ui">Cancel</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press <b class="gd-ui">Schedule</b>, the place filled in from the booking. On <b class="gd-ui">Check-ins and check-outs</b>, <b class="gd-ui">Unsorted photos</b> holds the photos taken with no booking chosen: tap them, choose the booking and press <b class="gd-ui">Put on the booking</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin turns the automatic jobs or the assignment off in Settings &gt; Program.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/fleet</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/565"><img src="/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg" alt="" loading="lazy" decoding="async" width="1230" height="565"><span class="gd-pin" style="left:17.9%;top:51.3%" aria-hidden="true">1</span></div></div></figure></div><h3 class="gd-h3">Shifts in your Google Calendar</h3><p class="gd-p">On your <b class="gd-ui">Profile</b> (and at the bottom of <b class="gd-ui">Field jobs</b> for Fleet), <b class="gd-ui">Add to my calendar</b> gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press <b class="gd-ui">Add to my calendar</b>, then <b class="gd-ui">Google Calendar</b> (or <b class="gd-ui">Apple Calendar</b> or <b class="gd-ui">Outlook</b>) and <b class="gd-ui">Add</b> in Google. Google refreshes it every few hours on its own. <b class="gd-ui">Regenerate link</b> stops the old link; <b class="gd-ui">Turn off</b> stops it.</p></section><section class="gd-task" id="fleet-shifts-and-who-gets-a-job" data-gd-task><h2 class="gd-h2">Shifts and who gets a job</h2><p class="gd-p">Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On <b class="gd-ui">Field jobs</b>, <b class="gd-ui">Shifts, next seven days</b> shows each day and how many people are on a shift, and each shift its jobs (<b class="gd-ui">Jobs on it</b>). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Need more? Press <b class="gd-ui">Publish shifts</b>: the first day&#39;s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Add a person</b> puts someone on a shift and <b class="gd-ui">Remove</b> takes them off. A person who has not passed the academy cannot take shifts or be given a job.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking&#39;s real time; the renter&#39;s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Unassign</b> takes a job off its person and its shift; tick <b class="gd-ui">Tell them</b> only if they should know. The Admins can be given a job too (no shift needed).</div></li></ol></div></section><section class="gd-task" id="fleet-missing-check-ins-and-check-outs" data-gd-task><h2 class="gd-h2">Missing check-ins and check-outs</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Missing check-in and check-out</b> on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Give to field staff</b> and choose the person: they add the photos and readings from their Today page.</div></li></ol></div></section><section class="gd-task" id="fleet-fleet-map" data-gd-task><h2 class="gd-h2">Fleet map</h2><p class="gd-p"><b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Fleet map</b>, the same as the Admin&#39;s, in tabs: <b class="gd-ui">Cars</b> (the map and each car&#39;s state, Late in red), <b class="gd-ui">Alerts</b>, <b class="gd-ui">Trips</b> and <b class="gd-ui">Events</b>. Every staff member sees the cars&#39; positions: customer service, Sales and Finance open the same map from <b class="gd-ui">Find a car</b> (<b class="gd-ui">Car map</b>), read only, and field staff under <b class="gd-ui">Map</b>. Every car page and booking page shows <b class="gd-ui">Where the car is</b>: moving or parked, when it last reported and <b class="gd-ui">Open on the map</b>, or <b class="gd-ui">No tracker yet</b>. Only Admins and fleet staff press <b class="gd-ui">Seen</b> on an alert. Each owner sees where their own cars are, never the renter or the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press a car for its card: the booking and renter, due-back time, last report, odometer, fuel, tracker battery and the trip under way.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press <b class="gd-ui">Seen</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.</div></li></ol></div></section><section class="gd-task" id="fleet-field-hours" data-gd-task><h2 class="gd-h2">Field hours</h2><p class="gd-p">Field staff clock in and out on their phones. You see who is clocked in and every shift of the monthly pay period, and you fix what they cannot.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Field hours</b>. <b class="gd-ui">Clocked in now</b> lists who is on, since when. <b class="gd-ui">Earlier period</b> and <b class="gd-ui">Later period</b> move between pay periods.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Someone forgot to clock out: press <b class="gd-ui">Clock out for them</b>, set the time they finished and write the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Someone forgot to clock in, or a time is wrong: <b class="gd-ui">Add hours</b> enters a shift, <b class="gd-ui">Change</b> fixes one and <b class="gd-ui">Remove</b> takes one out. Each needs a reason; the change is kept in a log with what it was before.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.</div></li></ol></div><h3 class="gd-h3">Where they clocked in</h3><p class="gd-p">The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.</p></section><section class="gd-task" id="fleet-daily-checks" data-gd-task><h2 class="gd-h2">Daily checks</h2><p class="gd-p">Twice a day: the opening check by 9:00 and the closing check by 18:00.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Daily checks</b> and choose <b class="gd-ui">Opening check</b> or <b class="gd-ui">Closing check</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each line shows what was found. Tick OK, or Problem with a note.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the opening check</b> (or <b class="gd-ui">Save the closing check</b>). You can save it again.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/checks</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/820"><img src="/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg" alt="" loading="lazy" decoding="async" width="1230" height="820"><span class="gd-pin" style="left:6.5%;top:15.4%" aria-hidden="true">1</span><span class="gd-pin" style="left:44.7%;top:42%" aria-hidden="true">2</span><span class="gd-pin" style="left:64.2%;top:94%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-check-a-car-out-or-in" data-gd-task><h2 class="gd-h2">Check a car out or in</h2><p class="gd-p">Fleet, Sales and Customer service check cars out and in from the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a confirmed booking press <b class="gd-ui">Check in (pickup)</b>; on a booking on rent, <b class="gd-ui">Check out (return)</b>. Today lists the ones due, each with its button.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Afterwards press <b class="gd-ui">Photo report</b>: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with <b class="gd-ui">Waive</b> and a reason. A reading missing after the return? Fleet and Finance press <b class="gd-ui">Correct the readings</b> on the photo report and type what the dashboard photo shows. The km and fuel are then billed by themselves.</div></li></ol></div></section><section class="gd-task" id="fleet-check-in-or-out-for-a-field-person" data-gd-task><h2 class="gd-h2">Check in or out for a field person</h2><p class="gd-p">A field person sends you the photos and the selfie (for example on WhatsApp). You enter the check-in (pickup) or check-out (return) for them, and they keep the credit.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking. Under <b class="gd-ui">Check-in, check-out and signing</b> open <b class="gd-ui">Check in with photos already taken</b> (pickup) or <b class="gd-ui">Check out with photos already taken</b> (return).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Under <b class="gd-ui">Entering this for a field person</b> pick their name. The list shows active field staff only.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Upload the photos, the dashboard photo and the selfie they sent. Confirm or type the odometer and the fuel. Set the time the car was handed over or returned.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Check in on one screen</b> or <b class="gd-ui">Check out on one screen</b>. The report shows the field person as the one who did it and you as the one who entered it; they get a notice.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The usual gates still apply: the deposit, the renter&#39;s signature on the check-in report and the tracker. Only an Admin can go past the deposit or the signature, with a reason. A job assigned to another field person cannot be entered for someone else: reassign it first.</div></li></ol></div></section><section class="gd-task" id="fleet-photo-reviews-after-a-return" data-gd-task><h2 class="gd-h2">Photo reviews after a return</h2><p class="gd-p">After each return, the field photo set waits under <b class="gd-ui">Photo reviews</b>. Compare it with the pickup set. Press <b class="gd-ui">Review done</b>, or <b class="gd-ui">Ask for a re-shoot</b> if a photo is missing or unclear.</p></section><section class="gd-task" id="fleet-similar-cars" data-gd-task><h2 class="gd-h2">Similar cars</h2><p class="gd-p">A possible duplicate never keeps a car off the site: it shows on the car&#39;s checklist until you decide. Only Same car takes it off.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Compare the permit, the plate and the photos.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Not a duplicate</b> with a note when they are different cars, or <b class="gd-ui">Same car</b> when they are.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/similar-cars</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/460"><img src="/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg" alt="" loading="lazy" decoding="async" width="1230" height="460"><span class="gd-pin" style="left:23.6%;top:30.4%" aria-hidden="true">1</span><span class="gd-pin" style="left:94.8%;top:30.4%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-rates-and-kilometres" data-gd-task><h2 class="gd-h2">Rates and kilometres</h2><p class="gd-p">From a listing, press <b class="gd-ui">The car and its rates</b>, or open the car from Field jobs and its <b class="gd-ui">Rates &amp; fees</b> tab.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Keep <b class="gd-ui">Use the defaults</b> for the kilometres, or choose <b class="gd-ui">Custom for this car</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check What renters pay under the fields, then press <b class="gd-ui">Save the rates</b>. Rates, kilometres and deposit save together.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Price limits</b>, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.</div></li></ol></div></section><section class="gd-task" id="fleet-listings-and-covering-plates" data-gd-task><h2 class="gd-h2">Listings and covering plates</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Listings</b>. A draft waiting shows Needs review. Open it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/listings</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/340"><img src="/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg" alt="" loading="lazy" decoding="async" width="1230" height="340"><span class="gd-pin" style="left:54.5%;top:49.1%" aria-hidden="true">1</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--side"><div class="gd-stepcol"><ol class="gd-ol" start="3"><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The listing&#39;s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. <b class="gd-ui">Undo</b> on a photo takes an automatic decision back. To cover one yourself, press <b class="gd-ui">Cover the plate</b>: the editor opens under the photo; <b class="gd-ui">Suggest the plate</b> asks for the box. A photo filed under the wrong shot: <b class="gd-ui">Remove</b> under it on the Photos card, then take the right one.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Drag over a plate to draw a box; drag a box to move it, its corner to resize it.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then <b class="gd-ui">Save the covered photo</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">No plate in the shot? <b class="gd-ui">No plate visible on this photo</b>.</div></li></ol></div><figure class="gd-fig gd-fig--phone"><div class="gd-phone"><div class="gd-imgwrap" style="aspect-ratio:390/776"><img src="/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg" alt="" loading="lazy" decoding="async" width="390" height="776"><span class="gd-pin" style="left:52.6%;top:78.9%" aria-hidden="true">3</span><span class="gd-pin" style="left:50%;top:43.8%" aria-hidden="true">4</span><span class="gd-pin" style="left:61.5%;top:62.1%" aria-hidden="true">5</span><span class="gd-pin" style="left:43.1%;top:92.3%" aria-hidden="true">6</span></div></div></figure></div><p class="gd-p">A car whose page starts with an inside photo: open the car, then the <b class="gd-ui">Listing</b> tab. Under <b class="gd-ui">What each photo shows</b>, choose the view each photo shows. The side and front views come first.</p><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.</div></aside></section><section class="gd-task" id="fleet-missing-angles-and-short-videos" data-gd-task><h2 class="gd-h2">Missing angles and short videos</h2><p class="gd-p">On a listing, below First photo (Sales: in the Marketplace kit of the car).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A required angle with no photo? Fleet and Sales press <b class="gd-ui">Make</b> and the angle (for example <b class="gd-ui">Make Rear</b>): the image model makes the view from the car&#39;s photos, within its free daily use. Check it is the same car, then <b class="gd-ui">Approve</b> or <b class="gd-ui">Reject</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Make a short video</b> for a 9:16 video of the car&#39;s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then <b class="gd-ui">Download</b> it or schedule it on your Marketing page (Scheduled posts).</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.</div></aside></section><section class="gd-task" id="fleet-publish-now" data-gd-task><h2 class="gd-h2">Publish now</h2><p class="gd-p">Customer service and fleet publish a car themselves; nothing has to be finished first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press <b class="gd-ui">Publish now</b>. With no rates yet it uses the suggested rates (similar cars, else the class defaults).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.</div></aside></section><section class="gd-task" id="fleet-calendar-sync-with-turo-and-other-platforms" data-gd-task><h2 class="gd-h2">Calendar sync with Turo and other platforms</h2><p class="gd-p"><b class="gd-ui">Fleet</b> &gt; <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Calendar sync</b>: a car listed on Turo or Getaround must never be booked twice.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Turo has no calendar link: Turo&#39;s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">An email the reader cannot place waits as &quot;Which car is this?&quot;: press <b class="gd-ui">Which car is this?</b> and press the right car (best guesses first). It is remembered for that car&#39;s next emails. If the dates or trip number are missing: <b class="gd-ui">Add as a Turo trip</b> (choose the car, check the dates) or <b class="gd-ui">Dismiss</b>. A trip whose email did not come: <b class="gd-ui">Add a Turo trip</b> on the car.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each Turo trip shows the guest&#39;s name and phone when Turo&#39;s email includes them. Contact a Turo guest only about their trip, never with promotions.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Turo cannot read our calendar: under &quot;Block on Turo&quot;, block each CarmaCars booking on the car&#39;s Turo calendar, then press <b class="gd-ui">Done on Turo</b>. Dates that changed or a booking cancelled here show the dates to free on Turo.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Getaround, Google Calendar or another platform with a calendar (iCal) link: open <b class="gd-ui">Add a calendar link</b>, choose the platform, paste it and press <b class="gd-ui">Add the link</b>. Copy the car&#39;s CarmaCars link for that platform with <b class="gd-ui">Copy</b> and paste it into the platform&#39;s calendar import.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.</div></li></ol></div><h3 class="gd-h3">Add the photos and readings</h3><p class="gd-p">A pickup or return recorded with the details later gives Fleet the task <b class="gd-ui">Add the photos and readings for CC-...</b>. Open the booking and press <b class="gd-ui">Add the check-in (or check-out) photos and readings</b>: the usual checklist opens without the ready check or the renter&#39;s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.</p></section><section class="gd-task" id="fleet-bookings-now" data-gd-task><h2 class="gd-h2">Bookings now</h2><p class="gd-p"><b class="gd-ui">Rentals</b> &gt; <b class="gd-ui">Bookings</b> opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as <b class="gd-ui">Out (pickup not recorded)</b> left without a check-in: press <b class="gd-ui">Mark picked up</b>, then add the photos, km and fuel from the task. A car overdue or due back today has <b class="gd-ui">Returned</b> (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.</p><h3 class="gd-h3">The renter says the car is back</h3><p class="gd-p">An urgent To do &quot;The renter says the car is back&quot; means the renter pressed <b class="gd-ui">I&#39;ve returned the car</b> on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter&#39;s photos), then press <b class="gd-ui">Confirm</b> (correct the odometer, fuel or time first if needed; the trip is completed) or <b class="gd-ui">Deny</b> with the reason (the renter is told and the notices start again).</p><p class="gd-p"><b class="gd-ui">Start a listing</b> takes the VIN from the car: <b class="gd-ui">Scan the barcode</b> in the door frame or under the windshield, or <b class="gd-ui">Photo of the VIN</b>.</p><p class="gd-p"><b class="gd-ui">Add photos</b> on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with <b class="gd-ui">Extra outside photos</b> or <b class="gd-ui">Extra inside and detail photos</b>; drag the extras into their order in the review and press <b class="gd-ui">Save the order</b>. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo&#39;s edge is cut off by itself. <b class="gd-ui">Cover the plate</b> opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press <b class="gd-ui">Frame the outside photos again</b> (then check the plates again). A bad cut-out (a mirror missing, background left): press <b class="gd-ui">Edit the cut-out</b>, erase or restore with the brush, move or size the car on the studio, then <b class="gd-ui">Save as a new version</b>. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick <b class="gd-ui">Use original colours</b> under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model&#39;s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press <b class="gd-ui">Apply showroom to this car</b>; <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Apply showroom to every car</b> does every car. Under a photo, <b class="gd-ui">Redo</b> makes it again and <b class="gd-ui">Back to the original</b> puts back the version before. <b class="gd-ui">Marketing photos</b> on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or <b class="gd-ui">Mix: a different scene on each photo</b>, then <b class="gd-ui">Make the marketing set</b>); the website&#39;s photos stay as they are. <b class="gd-ui">First photo</b> on a listing chooses what shows first on the site and in the Marketplace kit: <b class="gd-ui">Plain car</b>, <b class="gd-ui">With a model</b> (the image model&#39;s car-show photo, a fully clothed adult model beside the car) or <b class="gd-ui">Flyer</b> (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.</p></section><section class="gd-task" id="fleet-one-screen-many-photos-release-28" data-gd-task><h2 class="gd-h2">One screen, many photos (release 28)</h2><p class="gd-p"><b class="gd-ui">Import photos from a Google Drive link</b> on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Import photos from Drive</b> reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.</p><p class="gd-p">Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter&#39;s own photos join the same report; each photo shows who took it. On a car&#39;s page, record <b class="gd-ui">Pickup from owner</b> and <b class="gd-ui">Return to owner</b> with photos: the owner sees them.</p></section><section class="gd-task" id="fleet-repair-costs-on-a-car" data-gd-task><h2 class="gd-h2">Repair costs on a car</h2><p class="gd-p">On a car&#39;s page, <b class="gd-ui">Kickbacks and repairs</b> lists its repair costs and the kickbacks partners paid on it. <b class="gd-ui">Add a repair cost</b>: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.</p></section><section class="gd-task" id="fleet-parts-for-a-car-in-a-claim" data-gd-task><h2 class="gd-h2">Parts for a car in a claim</h2><p class="gd-p">Every claim has a parts list. <b class="gd-ui">Our claims</b> &gt; <b class="gd-ui">Parts to find</b> lists every open claim, the ones with parts still to find first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Our claims</b> and the claim, then <b class="gd-ui">Add parts</b>: write one part on each line.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. <b class="gd-ui">Edit</b> a part to add its part number (searches get exact) or how many you need.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Message to a supplier</b> holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Add a quote</b> for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press <b class="gd-ui">Choose</b> on the one to buy.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">An Admin buys the part and marks it ordered. When it arrives, press <b class="gd-ui">Mark received</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-when-a-check-stops-the-pickup-or-the-return-release-33" data-gd-task><h2 class="gd-h2">When a check stops the pickup or the return (release 33)</h2><p class="gd-p">On the booking page, <b class="gd-ui">What stops the pickup now</b> (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press <b class="gd-ui">Ask an Admin to override the pickup</b> (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking&#39;s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: <b class="gd-ui">Ask to record a past trip</b> with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.</p></section><section class="gd-task" id="fleet-incident-cards-release-34" data-gd-task><h2 class="gd-h2">Incident cards (release 34)</h2><p class="gd-p"><b class="gd-ui">Cars</b>, then <b class="gd-ui">Incident cards</b>, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car&#39;s page, <b class="gd-ui">Incident card</b> prints that car; on the list, <b class="gd-ui">Print all cars</b> prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.</p></section><section class="gd-task" id="fleet-government-forms-release-35" data-gd-task><h2 class="gd-h2">Government forms (release 35)</h2><p class="gd-p">The official ServiceOntario forms of each owner&#39;s car are on the owner&#39;s page and the car&#39;s page, under <b class="gd-ui">Government forms</b>. Open a form, press <b class="gd-ui">Change a value</b>, choose the box, type the value and the reason, and <b class="gd-ui">Save</b>: the form is made again as a new version, and the earlier versions stay under <b class="gd-ui">Versions</b> with their downloads. <b class="gd-ui">Back to the records</b> undoes a change. A form signed in ink or filed is never changed. <b class="gd-ui">Make again</b> keeps the values changed by hand unless you tick <b class="gd-ui">Discard the values changed by hand</b>. <b class="gd-ui">Owners</b>, then <b class="gd-ui">Government forms</b>, opens the forms&#39; mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under <b class="gd-ui">Earlier mappings</b>. Only the boxes are filled: the form&#39;s own text and layout never change.</p></section><section class="gd-task" id="fleet-odometer-and-fuel-at-every-check-in-and-check-out" data-gd-task><h2 class="gd-h2">Odometer and fuel at every check-in and check-out</h2><p class="gd-p">Every check-in and check-out on one screen asks for two photos besides the others:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Photo of the dashboard</b>: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, &quot;Odometer 45,210 km, fuel 3/4: correct?&quot;. Press <b class="gd-ui">Yes, correct</b>, or <b class="gd-ui">No, I will type it</b> and type the odometer and pick the fuel in eighths.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Selfie in front of the car</b>: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.</div></li></ol></div><p class="gd-p">At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking&#39;s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car&#39;s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.</p></section><section class="gd-task" id="fleet-change-the-car-of-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Change the car of a confirmed booking</h2><p class="gd-p">A car with a problem before pickup? On the booking, press <b class="gd-ui">Change the car</b>, choose a car free for the dates and say why. The price comes from the new car&#39;s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.</p></section><section class="gd-task" id="fleet-an-accident-reported-by-a-renter" data-gd-task><h2 class="gd-h2">An accident reported by a renter</h2><p class="gd-p">A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.</p></section><section class="gd-task" id="fleet-payments-and-calls-release-35" data-gd-task><h2 class="gd-h2">Payments and calls (release 35)</h2><p class="gd-p">Fleet takes payments on a booking&#39;s <b class="gd-ui">Money</b> tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.</p><p class="gd-p">Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and <b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Calls and texts</b> is your inbox. A car late back has <b class="gd-ui">Returning now</b> on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.</p><p class="gd-p">The official ServiceOntario forms of each owner&#39;s car are on the owner&#39;s page and the car&#39;s page, under <b class="gd-ui">Government forms</b>. Open a form, press <b class="gd-ui">Change a value</b>, choose the box, type the value and the reason, and <b class="gd-ui">Save</b>: the form is made again as a new version, and the earlier versions stay under <b class="gd-ui">Versions</b> with their downloads. <b class="gd-ui">Back to the records</b> undoes a change. A form signed in ink or filed is never changed. <b class="gd-ui">Make again</b> keeps the values changed by hand unless you tick <b class="gd-ui">Discard the values changed by hand</b>. <b class="gd-ui">Owners</b>, then <b class="gd-ui">Government forms</b>, opens the forms&#39; mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under <b class="gd-ui">Earlier mappings</b>. Only the boxes are filled: the form&#39;s own text and layout never change. The owner signs each form on screen: the page shows <b class="gd-ui">Owner&#39;s signature</b> beside the form (who, when, the version) and <b class="gd-ui">Download the print-ready form</b> has no signature on it. A value changed after signing shows <b class="gd-ui">Changed since signed</b> and the owner is asked to sign again.</p></section><section class="gd-task" id="fleet-close-ended-trips" data-gd-task><h2 class="gd-h2">Close ended trips</h2><p class="gd-p">A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.</p><p class="gd-p"><b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Close ended trips</b>: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press <b class="gd-ui">Close</b>. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has <b class="gd-ui">Mark settled (released by expiry)</b>.</p></section><section class="gd-task" id="fleet-the-primary-photo-release-43" data-gd-task><h2 class="gd-h2">The primary photo (release 43)</h2><p class="gd-p">The first photo of a car is always its front exterior. When a car shows the flag <b class="gd-ui">Primary photo is not exterior</b> on the Vehicles list, its best outside photo is not on the site yet: add or approve one. <b class="gd-ui">Make the photos in the Gemini studio</b> on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked <b class="gd-ui">AI generated</b>. A photo the check refuses three times stays off the site, flagged. Fleet also has the <b class="gd-ui">Photo standard</b> card on Listings: each car&#39;s photos at the standard, AI angles, flagged photos and last run, with <b class="gd-ui">Redo this car now</b> and <b class="gd-ui">Redo every car</b>. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.</p></section><section class="gd-task" id="fleet-field-applicant-calls-release-35" data-gd-task><h2 class="gd-h2">Field applicant calls (release 35)</h2><p class="gd-p">Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. <b class="gd-ui">Field applicant calls</b> on your home page lists the six slots and who took each one.</p></section><section class="gd-task" id="fleet-value-and-fuel-on-the-car-page-release-35" data-gd-task><h2 class="gd-h2">Value and fuel on the car page (release 35)</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; the car &gt; <b class="gd-ui">Overview</b> &gt; <b class="gd-ui">Value and fuel</b>:</p><ul class="gd-ul"><li><b class="gd-ui">Canadian Black Book value</b> (with the date checked) or an <b class="gd-ui">Estimated value (when no Black Book)</b>: renters on credit card coverage are checked against it. With neither, they go to staff review.</li><li><b class="gd-ui">Tank (litres)</b> and <b class="gd-ui">Fuel grade</b> (regular, premium or diesel; empty uses the class), or <b class="gd-ui">Battery (kWh)</b> for an electric car. Empty uses the default in Program settings.</li></ul><p class="gd-p">Press <b class="gd-ui">Save</b>. Customer service sees the card; only Fleet and an Admin change it.</p></section><section class="gd-task" id="fleet-shifts-delivery-and-fuel-release-35" data-gd-task><h2 class="gd-h2">Shifts, delivery and fuel (release 35)</h2><ul class="gd-ul"><li>The shift board shows each field person&#39;s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.</li><li>You can approve new staff at the fourth onboarding step, or reject with a reason.</li><li>Delivery is priced by distance from 1571 The Queensway, Unit D; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.</li><li>An Admin can delete a car that has only test bookings; a car with a real booking stays.</li></ul></section><section class="gd-task" id="fleet-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="fleet-a-lead-you-handle-on-a-call-release-37" data-gd-task><h2 class="gd-h2">A lead you handle on a call (release 37)</h2><p class="gd-p">When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sales</b>). Every call you handle adds the time again.</p><ul class="gd-ul"><li>Sales see <b class="gd-ui">Being handled by</b> your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and <b class="gd-ui">Next lead</b> skips it.</li><li>Another customer service or Fleet person can still work it; their call or note takes the hold over.</li><li>When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can <b class="gd-ui">Release hold</b> earlier.</li><li>A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.</li><li>Nobody who has not finished onboarding holds a lead.</li></ul></section><section class="gd-task" id="fleet-check-in-and-check-out-on-one-screen-release-42" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen (release 42)</h2><p class="gd-p"><b class="gd-ui">Start the check-in (pickup)</b> and <b class="gd-ui">Start the check-out (return)</b> on the booking, and <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b> on the To do list, open the same screen field staff use, made for a phone held in one hand:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car&#39;s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos are one tap each: <b class="gd-ui">Take this photo</b> always shows the next angle.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The button at the bottom says what is still needed (for example &quot;Next: Odometer&quot;) and takes you to it. When everything is in, press <b class="gd-ui">Hand over the keys</b> or <b class="gd-ui">Complete the return</b>.</div></li></ol></div><p class="gd-p">Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.</p><p class="gd-p"><b class="gd-ui">Check in with photos already taken (from the gallery)</b> is still under the button, for a car that was photographed earlier.</p></section><section class="gd-task" id="fleet-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="fleet-every-view-generated-from-the-car-s-photos-release-47" data-gd-task><h2 class="gd-h2">Every view generated from the car&#39;s photos (release 47)</h2><p class="gd-p">Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car&#39;s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car&#39;s record. On <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Generated set</b> shows each car&#39;s views made out of nine; <b class="gd-ui">Redo this car now</b> makes them again.</p></section><section class="gd-task" id="fleet-picked-up-deposit-pending-release-48" data-gd-task><h2 class="gd-h2">Picked up, deposit pending (release 48)</h2><p class="gd-p">When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open <b class="gd-ui">Let the car go with the deposit owed</b>, say why, and go on with the check-in. On a booking, <b class="gd-ui">Record the pickup now</b> has the box <b class="gd-ui">Deposit not taken yet: let the car go owing it, because</b>, and the check-in panel has <b class="gd-ui">Deposit not taken: let the car go owing it</b>. The booking then shows <b class="gd-ui">Deposit pending $X</b> everywhere. Each morning the renter&#39;s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.</p></section><section class="gd-task" id="fleet-studio-renders-release-48" data-gd-task><h2 class="gd-h2">Studio renders (release 48)</h2><ul class="gd-ul"><li>Every car&#39;s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.</li><li>Renders go live by themselves. You get &quot;Studio photos live&quot; in your next digest: check the colour, wheels and trim, and that the side profile faces left.</li><li>Something is off: open the car, <b class="gd-ui">Studio photos</b>, then <b class="gd-ui">Make again</b> or <b class="gd-ui">Take off the site</b>.</li><li>To render every published car now: <b class="gd-ui">Listings</b>, <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Render every published car</b>.</li></ul></section><section class="gd-task" id="fleet-evidence-for-every-fee-release-48" data-gd-task><h2 class="gd-h2">Evidence for every fee (release 48)</h2><p class="gd-p">Every fee is charged only with its evidence. On a booking&#39;s Money tab, <b class="gd-ui">Evidence for every fee</b> lists each fee with what it needs, what was found by itself and what is missing.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee that Needs evidence has a To do in the Fleet queue (titled &quot;Field:&quot; when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Attach evidence</b> on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Add a return charge</b>: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter&#39;s). Add each actual cost with its receipt.</div></li></ol></div></section><section class="gd-task" id="fleet-tracker-events-and-pound-flags-release-48" data-gd-task><h2 class="gd-h2">Tracker events and pound flags (release 48)</h2><p class="gd-p">On the <b class="gd-ui">Fleet map</b>, below the map and the alerts. It shows once an Admin has turned Tracker events on.</p><p class="gd-p"><b class="gd-ui">Tracker events</b> lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car&#39;s owner are told by themselves; you do not need to message them about the event itself.</p><ul class="gd-ul"><li>A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses <b class="gd-ui">Charge</b>; you do not.</li><li>Harsh driving and a speed over the alert level are a heads-up only.</li><li>A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.</li></ul><p class="gd-p"><b class="gd-ui">A car that leaves Ontario or Canada</b>: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.</p><p class="gd-p"><b class="gd-ui">Pound flags</b>: a car parked at a known pound.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">You get an urgent To do and alert. Open <b class="gd-ui">Pound flags</b>: the lot&#39;s phone and hours are on the row.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Record the path</b> and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), <b class="gd-ui">Recovered, nothing to charge</b>, or <b class="gd-ui">Not a pound</b>. Write what happened in a sentence.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.</div></aside><p class="gd-p"><b class="gd-ui">Pound lots</b> are listed below, read only. Tell an Admin when a lot&#39;s phone or hours are wrong, or a pound is missing.</p></section><section class="gd-task" id="fleet-one-look-studio-renders-only-release-50" data-gd-task><h2 class="gd-h2">One look: studio renders only (release 50)</h2><p class="gd-p">Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos&#39; angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car&#39;s record. <b class="gd-ui">Photo standard</b> &gt; <b class="gd-ui">Studio grid</b> shows every car&#39;s views side by side with <b class="gd-ui">Live</b>, <b class="gd-ui">Gate refused</b> or <b class="gd-ui">Flagged</b> and why.</p></section><section class="gd-task" id="fleet-sign-first-then-cars" data-gd-task><h2 class="gd-h2">Sign first, then cars</h2><p class="gd-p">An owner&#39;s cars move only once the owner has signed their agreement and each car&#39;s Schedule A entry. On the owner&#39;s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car&#39;s tier and plate.</p><p class="gd-p">A confirmed booking whose pickup was never recorded shows as &quot;Pickup not recorded, car presumed out&quot;: record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.</p></section><section class="gd-task" id="fleet-check-in-visits-release-50" data-gd-task><h2 class="gd-h2">Check-in visits (release 50)</h2><p class="gd-p">A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Checks</b> &gt; <b class="gd-ui">Check-in visits</b>. <b class="gd-ui">Booked</b> comes first, then <b class="gd-ui">Due</b>, <b class="gd-ui">Overdue</b> (soft: a friendly call is fine) and <b class="gd-ui">Done</b>. You get an email and a notice when a renter picks a time, and the morning of a visit.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Do the visit</b>: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the visit</b>. The reading and the tread go into the car&#39;s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Book a time for the renter</b> picks an office slot for them; <b class="gd-ui">Skip this month</b> needs the reason; <b class="gd-ui">Start a visit now</b> is for a renter who drops by.</div></li></ol></div><p class="gd-p">On the booking page, <b class="gd-ui">Check-in visits</b> shows the next one and turns them on for any rental, off for this one, or back to the rule.</p></section><section class="gd-task" id="fleet-log-an-expense-from-the-receipt" data-gd-task><h2 class="gd-h2">Log an expense from the receipt</h2><p class="gd-p"><b class="gd-ui">Maintenance</b> &gt; <b class="gd-ui">Expenses</b>, on a phone or a computer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Take a photo</b> (or <b class="gd-ui">Upload photos</b>). Add more photos of the same receipt if it is long.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Who pays: the car&#39;s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose <b class="gd-ui">My own money (pay me back)</b> to be paid back.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save</b>. The expense is listed under Logged from receipts, with its photos.</div></li></ol></div></section><section class="gd-task" id="fleet-ownership-documents-in-bulk" data-gd-task><h2 class="gd-h2">Ownership documents in bulk</h2><p class="gd-p"><b class="gd-ui">Fleet</b> &gt; <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Ownership documents</b></p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Choose the files</b> and pick every permit photo or PDF at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press <b class="gd-ui">File it on this car</b>. The owner sees it in their portal under Documents and gets an email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A file that matched no car waits under Waiting for a car: open the file, choose the car and press <b class="gd-ui">File it on this car</b>, or set it aside with the reason. Fleet has a To do while any file waits.</div></li></ol></div></section><section class="gd-task" id="fleet-add-old-photos" data-gd-task><h2 class="gd-h2">Add old photos</h2><p class="gd-p"><b class="gd-ui">Add old photos</b> (a tab beside <b class="gd-ui">Check-in visits</b>: Fleet under <b class="gd-ui">Checks</b>, customer service under its <b class="gd-ui">Check-in visits</b> link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (<span class="gd-url">old_photos_days</span>), searchable by plate, car, renter or number. Choose <b class="gd-ui">Check-in</b> or <b class="gd-ui">Check-out</b> and pick many photos at once; they upload in the background and resume after a bad signal. <b class="gd-ui">A pile of photos</b> groups a pile by the time each was taken (<span class="gd-url">old_photos_group_minutes</span>), reads the plate where it can, and suggests the check-in or check-out within <span class="gd-url">old_photos_match_hours</span> of it; one tap confirms a group. The photos show on the booking&#39;s photo report as &quot;added later by&quot; the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Every car list has a search box (make, model, year, plate or car ID) and a <b class="gd-ui">Whose car</b> choice: company cars, one partner (01 Motors, Sauga City) or one owner.</div></aside></section>');
-- GUIDES 7630 END
