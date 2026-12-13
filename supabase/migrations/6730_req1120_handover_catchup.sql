-- 6730 (REQ-1120, Dec 12 2026): the handover photo catch-up. One screen (Add old photos > A pile of photos, and the
-- Upload many photos links of Admin, staff and field) takes a camera roll of check-in and check-out photos and files each
-- session under its booking. This migration gives that screen what the owner's catch-up page had:
--   * app.old_photo_suggest (same call, more answer): each group is matched by its middle time. A check-in matches from 12 h
--     before the pickup to 48 h after it (a confirmed booking whose check-in was never recorded too); a check-out from 48 h
--     before the return to 48 h after it, or, for a car still out past its return, up to now plus 1 h at half the cost.
--     The group gets check = true when the match is unclear: the runner-up is within 2 h (4 h on another plate), the time
--     came from the file date (weak), or the best match is more than 18 h off. Each option carries its flags: check-in not
--     recorded, due back N days ago, other open bookings on the same car, insurance replacement, the deposit word, the
--     report's photo count, whether the readings are missing and who the handover is tagged to.
--   * app.catchup_report_set (ops_do catchup_report_set): the odometer and the fuel on a check-in or check-out report that
--     has none yet (never overwrites a reading), and the person who did the handover (performed_by). Field staff tag only
--     themselves; an Admin, Fleet or customer service tag anyone who works here.
--   * app.catchup_tagged (ops_read catchup_tagged): "Tagged to me": the check-ins and check-outs tagged to this person in
--     the window that still miss photos or readings.
--   * app.old_photos_may: Sales too (they had Upload many photos, 6415, which this screen replaces).
-- Recording a check-in or check-out that never happened in the system stays with handover_record_now and handover_override
-- (the same doors as the booking page and the connector's record_handover and override_handover).
-- Test: supabase/tests/99_fleet_on_behalf_handover.sql (6730 block).

create or replace function app.old_photos_may(p_by uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.user_is_admin(p_by), false) or coalesce(app.user_va_has(p_by, 'fleet', 'cs', 'sales'), false) or coalesce(app.user_is_field(p_by), false)
$$;

create or replace function app.catchup_deposit_word(b bookings) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when coalesce(b.deposit_cents, 0) <= 0 then 'none'
    when b.deposit_waived_at is not null then 'waived'
    else coalesce((select case when d.status = 'held' then 'held'
                               when d.status in ('captured', 'settled', 'carried_forward') then 'collected'
                               when d.status = 'failed' then 'failed'
                               when d.status = 'released' then 'released' end
                     from deposits d where d.booking_id = b.id), 'not_taken') end
$$;

create or replace function app.old_photo_suggest(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_since timestamptz := now() - make_interval(days => coalesce((app.settings()).old_photos_days, 60));
  g jsonb;
  v_from timestamptz;
  v_to timestamptz;
  v_mid timestamptz;
  v_plate text;
  v_car uuid;
  v_opts jsonb;
  v_best jsonb;
  v_next jsonb;
  v_check boolean;
  v_why text;
  v_out jsonb := '[]'::jsonb;
begin
  if not app.old_photos_may(p_by) then raise exception 'Only an Admin, Fleet, customer service or field staff add old photos' using errcode = '42501'; end if;
  if jsonb_typeof(p -> 'groups') is distinct from 'array' or jsonb_array_length(p -> 'groups') > 200 then raise exception 'Send the groups' using errcode = '22023'; end if;
  for g in select * from jsonb_array_elements(p -> 'groups') loop
    begin
      v_from := (g ->> 'from')::timestamptz; v_to := coalesce((g ->> 'to')::timestamptz, v_from);
      v_mid := coalesce(nullif(g ->> 'mid', '')::timestamptz, v_from + (v_to - v_from) / 2);
    exception when others then v_from := null; v_to := null; v_mid := null; end;
    v_plate := app.old_photo_plate(g ->> 'plate');
    v_car := case when v_plate is not null then (select v.id from vehicles v where app.old_photo_plate(v.plate) = v_plate limit 1) end;
    v_opts := '[]'::jsonb;
    if v_mid is not null then
      select coalesce(jsonb_agg(o.j order by o.cost, o.mine desc, o.n), '[]'::jsonb) into v_opts from (
        select b.booking_number n, c.cost, app.field_handled(p_by, b.id) mine,
               jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'kind', c.kind, 'at', c.at, 'car', app.vehicle_name(b.vehicle_id),
                 'plate', v.plate, 'renter', r.legal_name, 'minutes_off', round(c.cost / 60), 'needs_record', c.needs_record,
                 'flags', jsonb_build_object(
                   'checkin_not_recorded', b.status = 'confirmed',
                   'due_back_days', case when b.status = 'on_rent' and b.return_at < now() then floor(extract(epoch from now() - b.return_at) / 86400)::integer end,
                   'other_open', (select count(*) from bookings x where x.vehicle_id = b.vehicle_id and x.id <> b.id and x.status = 'on_rent')::integer,
                   'insurer', b.insurer_id is not null,
                   'deposit', app.catchup_deposit_word(b)),
                 'report', (select jsonb_build_object('photos', (select count(*) from condition_report_photos ph where ph.condition_report_id = cr.id and ph.shot <> 'licence'),
                                                      'readings_missing', cr.odometer_km is null or cr.fuel_pct is null,
                                                      'tagged_to', (select u.full_name from users u where u.id = cr.performed_by))
                              from condition_reports cr where cr.booking_id = b.id and cr.kind = c.kind)) j
          from bookings b
          left join vehicles v on v.id = b.vehicle_id left join renters r on r.id = b.renter_id
          cross join lateral (
            -- the check-in: 12 h before the pickup to 48 h after it; never recorded yet when the booking is still confirmed
            select 'pickup'::text kind, coalesce(b.handed_over_at, b.pickup_at) at, abs(extract(epoch from v_mid - coalesce(b.handed_over_at, b.pickup_at))) cost,
                   b.status = 'confirmed' needs_record
             where b.status::text in ('confirmed', 'on_rent', 'returned', 'closed')
               and v_mid between coalesce(b.handed_over_at, b.pickup_at) - interval '12 hours' and coalesce(b.handed_over_at, b.pickup_at) + interval '48 hours'
            union all
            -- the check-out: 48 h either side of the return; a car still out past its return, up to now plus 1 h at half the cost
            select 'return', coalesce(b.checked_in_at, b.return_at),
                   case when b.status = 'on_rent' and b.return_at < now() then abs(extract(epoch from v_mid - b.return_at)) / 2
                        else abs(extract(epoch from v_mid - coalesce(b.checked_in_at, b.return_at))) end,
                   b.status = 'on_rent'
             where b.status::text in ('on_rent', 'returned', 'closed')
               and v_mid >= coalesce(b.checked_in_at, b.return_at) - interval '48 hours'
               and v_mid <= case when b.status = 'on_rent' and b.return_at < now() then now() + interval '1 hour' else coalesce(b.checked_in_at, b.return_at) + interval '48 hours' end
               and v_mid >= coalesce(b.handed_over_at, b.pickup_at)
          ) c
         where b.booking_type <> 'owner'
           and (coalesce(b.handed_over_at, b.pickup_at) >= v_since or coalesce(b.checked_in_at, b.return_at) >= v_since)
           and (v_car is null or b.vehicle_id = v_car)
         order by c.cost, 3 desc, 1 limit 4) o;
    end if;
    v_best := v_opts -> 0; v_next := v_opts -> 1;
    v_why := case
      when v_best is null then null
      when coalesce((g ->> 'weak')::boolean, false) then 'weak_time'
      when (v_best ->> 'minutes_off')::numeric > 18 * 60 then 'far'
      when v_next is not null and ((v_next ->> 'minutes_off')::numeric - (v_best ->> 'minutes_off')::numeric) <
           case when app.old_photo_plate(v_next ->> 'plate') is distinct from app.old_photo_plate(v_best ->> 'plate') then 240 else 120 end then 'close_runner_up'
    end;
    v_check := v_why is not null;
    v_out := v_out || jsonb_build_object('i', g -> 'i', 'plate', v_plate, 'plate_matched', v_car is not null, 'check', v_check, 'check_why', v_why, 'options', v_opts);
  end loop;
  return jsonb_build_object('groups', v_out);
end $$;

create or replace function app.catchup_report_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  c condition_reports;
  v_kind text := p ->> 'kind';
  v_km integer;
  v_fuel integer;
  v_who uuid;
  v_lead boolean := coalesce(app.user_is_admin(p_by), false) or coalesce(app.user_va_has(p_by, 'fleet', 'cs'), false);
  v_word text := case v_kind when 'pickup' then 'check-in' else 'check-out' end;
  v_done text[] := '{}';
begin
  if not app.old_photos_may(p_by) then raise exception 'Only an Admin, Fleet, customer service or field staff add old photos' using errcode = '42501'; end if;
  if v_kind is null or v_kind not in ('pickup', 'return') then raise exception 'Choose the check-in or the check-out' using errcode = '22023'; end if;
  begin
    v_km := nullif(p ->> 'odometer_km', '')::numeric::integer;
    v_fuel := nullif(p ->> 'fuel_pct', '')::numeric::integer;
    v_who := nullif(p ->> 'done_by', '')::uuid;
  exception when others then raise exception 'Check the odometer, the fuel and the person' using errcode = '22023'; end;
  if v_km is not null and (v_km < 0 or v_km > 1500000) then raise exception 'The odometer is 0 to 1,500,000 km' using errcode = '22023'; end if;
  if v_fuel is not null and v_fuel not between 0 and 100 then raise exception 'The fuel or charge level is 0 to 100%%' using errcode = '22023'; end if;
  select * into b from bookings where id::text = coalesce(p ->> 'booking', '') or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select * into c from condition_reports where booking_id = b.id and kind = v_kind for update;
  if c.id is null then raise exception 'Booking % has no % report yet: add its photos or record it first', b.booking_number, v_word using errcode = '23514'; end if;
  if c.performed_at < now() - make_interval(days => coalesce((app.settings()).old_photos_days, 60)) then
    raise exception 'The % of % is older than % days', v_word, b.booking_number, coalesce((app.settings()).old_photos_days, 60) using errcode = '23514';
  end if;
  if v_who is not null then
    if not (coalesce(app.user_is_admin(v_who), false) or coalesce(app.user_is_staff(v_who), false) or coalesce(app.user_is_field(v_who), false)) then
      raise exception 'Tag someone who works here' using errcode = '22023';
    end if;
    if not v_lead and v_who <> p_by then raise exception 'Field staff tag only themselves' using errcode = '42501'; end if;
    if c.performed_by is distinct from v_who then
      update condition_reports set performed_by = v_who where id = c.id;
      v_done := v_done || 'tagged'::text;
    end if;
  end if;
  -- a reading on file is never overwritten here (a typed reading on the report wins)
  if v_km is not null and c.odometer_km is null then update condition_reports set odometer_km = v_km where id = c.id; v_done := v_done || 'odometer'::text; end if;
  if v_fuel is not null and c.fuel_pct is null then update condition_reports set fuel_pct = v_fuel where id = c.id; v_done := v_done || 'fuel'::text; end if;
  if cardinality(v_done) > 0 then
    perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
      format('The %s %s added later by %s', v_word,
        array_to_string(array_remove(array[case when 'tagged' = any(v_done) then 'is tagged to ' || coalesce((select full_name from users where id = v_who), 'staff') end,
          case when 'odometer' = any(v_done) or 'fuel' = any(v_done) then 'readings' end], null), ' and '),
        coalesce((select full_name from users where id = p_by), 'staff')),
      p_by, 'staff', jsonb_build_object('kind', v_kind, 'catchup', true, 'set', to_jsonb(v_done)));
  end if;
  select * into c from condition_reports where id = c.id;
  return jsonb_build_object('report_id', c.id, 'set', to_jsonb(v_done), 'odometer_km', c.odometer_km, 'fuel_pct', c.fuel_pct,
    'tagged_to', (select full_name from users where id = c.performed_by));
end $$;

create or replace function app.catchup_tagged(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.old_photos_may(p_by) then raise exception 'Only an Admin, Fleet, customer service or field staff add old photos' using errcode = '42501'; end if;
  return jsonb_build_object('rows', coalesce((select jsonb_agg(x.j order by x.at desc) from (
    select c.performed_at at, jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'kind', c.kind, 'at', c.performed_at,
             'car', app.vehicle_name(b.vehicle_id), 'plate', v.plate, 'photos', n.photos, 'readings_missing', c.odometer_km is null or c.fuel_pct is null) j
      from condition_reports c join bookings b on b.id = c.booking_id left join vehicles v on v.id = b.vehicle_id
      cross join lateral (select count(*)::integer photos from condition_report_photos ph where ph.condition_report_id = c.id and ph.shot <> 'licence') n
     where c.performed_by = p_by and c.kind in ('pickup', 'return') and b.booking_type <> 'owner'
       and c.performed_at >= now() - make_interval(days => coalesce((app.settings()).old_photos_days, 60))
       and (n.photos = 0 or c.odometer_km is null or c.fuel_pct is null)
     order by c.performed_at desc limit 60) x), '[]'::jsonb));
end $$;

-- ================================================================ the door
do $$ begin
  if exists (select 1 from pg_proc where proname = 'door_pre6730' and pronamespace = 'app'::regnamespace) then raise exception '6730 ran twice'; end if;
end $$;
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6730;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call = 'ops_read' and p_name = 'catchup_tagged') or (p_call = 'ops_do' and p_name = 'catchup_report_set') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'catchup_tagged' then app.catchup_tagged(p_user) else app.catchup_report_set(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
  return app.door_pre6730(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6730(uuid, text, text, text, jsonb)'::regprocedure);

revoke all on function app.catchup_deposit_word(bookings), app.catchup_report_set(uuid, jsonb), app.catchup_tagged(uuid), app.door_pre6730(uuid, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function app.catchup_deposit_word(bookings), app.catchup_report_set(uuid, jsonb), app.catchup_tagged(uuid), app.door_pre6730(uuid, text, text, text, jsonb)
  to service_role;
