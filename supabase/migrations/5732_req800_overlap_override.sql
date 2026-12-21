-- 5732: Admin override for two live bookings on the same car at the same time (REQ-800, owner Dec 6 2026: "Bookings
-- overlapped on the car. You're supposed to allow an override for this to actually happen. You actually can't be inputting
-- incorrect information."). SCHEMA_MARKER is set centrally. No applied migration is edited.
-- Before: the car's availability check (app.vehicle_is_available, used by revive, Book it now, the offer and the car change)
-- and the exclusion constraint bookings_no_double_booking refused any overlap, so a real overlap (CC-10745 and CC-10743 on the
-- GLA, Dec 3) could only be recorded by moving a booking to a car it never used.
-- Now:
--   1. bookings.overlap_override_at, _by, _reason: an Admin marks ONE booking as allowed to overlap, with a reason. Only Admins
--      (app.booking_overlap_allow, the guard trigger on the columns); staff are refused as before.
--   2. The availability check of a booking with the override leaves out ONLY the bookings the Admin allowed it to overlap
--      (overlap_override_with, and their turnaround blocks); a third booking, a calendar block or new dates outside them still
--      refuse it. Every other booking, the public site included, still sees the car as taken. The exclusion constraint leaves
--      out a booking with the override.
--   3. Logged: the audit row (audit_bookings) and an event on BOTH bookings' histories, each naming the other.
--   4. Shown on both bookings: the booking read carries "overlaps" (the other live bookings on the car in that window, and
--      which side has the override), shown at the top of the booking page.
--   5. Revive takes overlap_reason (the Admin dialog and the connector's revive_booking): the override and the revive in one
--      transaction. The connector also has allow_booking_overlap (preview, then confirm).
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
alter table bookings
  add column overlap_override_at timestamptz,
  add column overlap_override_by uuid references users (id),
  add column overlap_override_reason text,
  add column overlap_override_with uuid[] not null default '{}',
  add constraint bookings_overlap_override_reason check (overlap_override_at is null or length(btrim(coalesce(overlap_override_reason, ''))) >= 5);
comment on column bookings.overlap_override_at is 'REQ-800 (5732): an Admin allowed this booking to overlap another live booking on the same car (reason and Admin beside it).';
create trigger bookings_guard_overlap_columns before update on bookings
  for each row execute function app.guard_admin_columns('overlap_override_at', 'overlap_override_by', 'overlap_override_reason', 'overlap_override_with');

-- the exclusion constraint leaves out a booking with the override (the same rule otherwise)
alter table bookings drop constraint bookings_no_double_booking;
alter table bookings add constraint bookings_no_double_booking
  exclude using gist (vehicle_id with =, rental_window with &&)
  where (status in ('confirmed', 'on_rent') and blocks_calendar and overlap_override_at is null);

-- ================================================================ 2. availability
alter function app.vehicle_is_available(uuid, timestamptz, timestamptz, uuid) rename to vehicle_is_available_pre5732;

-- the live bookings on the car that keep it from p_booking's dates (the same rule as the availability check, turnaround included)
create function app.booking_blockers(p_booking uuid) returns uuid[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(x.id order by x.pickup_at), '{}')
    from bookings b
    cross join lateral (select make_interval(mins => app.turnaround_minutes(b.vehicle_id)) turn) t
    join bookings x on x.vehicle_id = b.vehicle_id and x.id <> b.id and x.blocks_calendar
                   and x.status in ('pending_payment', 'confirmed', 'on_rent') and not app.unpaid_hold_over(x)
                   and x.pickup_at - t.turn < b.return_at
                   and x.return_at + case when exists (select 1 from vehicle_calendar_blocks k where k.booking_id = x.id and k.source = 'turnaround')
                                          then interval '0' else t.turn end > b.pickup_at
   where b.id = p_booking
$$;
revoke all on function app.booking_blockers(uuid) from public, anon, authenticated;
grant execute on function app.booking_blockers(uuid) to service_role;

create function app.vehicle_is_available(p_vehicle uuid, p_from timestamptz, p_to timestamptz, p_ignore_booking uuid default null) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_with uuid[];
  v_turn interval;
begin
  select overlap_override_with into v_with from bookings
   where id = p_ignore_booking and vehicle_id = p_vehicle and overlap_override_at is not null;
  if v_with is null or cardinality(v_with) = 0 then
    return app.vehicle_is_available_pre5732(p_vehicle, p_from, p_to, p_ignore_booking);
  end if;
  -- the booking has the Admin's overlap override: the same check, leaving out only the bookings it was allowed to overlap
  if p_vehicle is null or p_from is null or p_to is null or p_to <= p_from then return false; end if;
  v_turn := make_interval(mins => app.turnaround_minutes(p_vehicle));
  return not exists (
           select 1 from bookings b
            where b.vehicle_id = p_vehicle and b.blocks_calendar and b.status in ('pending_payment', 'confirmed', 'on_rent') and not app.unpaid_hold_over(b)
              and b.id <> p_ignore_booking and b.id <> all (v_with)
              and b.pickup_at - v_turn < p_to
              and b.return_at + case when exists (select 1 from vehicle_calendar_blocks k where k.booking_id = b.id and k.source = 'turnaround')
                                     then interval '0' else v_turn end > p_from)
     and not exists (
           select 1 from vehicle_calendar_blocks c
            where c.vehicle_id = p_vehicle and c.removed_at is null
              and c.booking_id is distinct from p_ignore_booking and (c.booking_id is null or c.booking_id <> all (v_with))
              and c.starts_at < p_to and (c.ends_at is null or c.ends_at > p_from));
end $$;
select pg_temp.copy_grants('app.vehicle_is_available(uuid, timestamptz, timestamptz, uuid)'::regprocedure, 'app.vehicle_is_available_pre5732(uuid, timestamptz, timestamptz, uuid)'::regprocedure);

-- ================================================================ 3. what overlaps a booking (shown on both)
create function app.booking_overlaps(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('booking_number', o.booking_number, 'status', o.status, 'pickup_at', o.pickup_at, 'return_at', o.return_at,
           'override_here', here, 'override_there', not here,
           'reason', case when here then b.overlap_override_reason else o.overlap_override_reason end,
           'by', (select u.full_name from users u where u.id = case when here then b.overlap_override_by else o.overlap_override_by end),
           'at', case when here then b.overlap_override_at else o.overlap_override_at end) order by o.pickup_at), '[]'::jsonb)
    from bookings b
    join bookings o on o.vehicle_id = b.vehicle_id and o.id <> b.id
    cross join lateral (select b.overlap_override_at is not null and o.id = any (b.overlap_override_with) as here) h
   where b.id = p_booking
     and ((b.overlap_override_at is not null and o.id = any (b.overlap_override_with))
       or (o.overlap_override_at is not null and b.id = any (o.overlap_override_with)))
     and o.status in ('tentative', 'pending_payment', 'confirmed', 'on_rent')
$$;
revoke all on function app.booking_overlaps(uuid) from public, anon, authenticated;
grant execute on function app.booking_overlaps(uuid) to service_role;

-- ================================================================ 4. the Admin action
create function app.booking_overlap_allow(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_on boolean := coalesce((p ->> 'on')::boolean, true);
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', p ->> 'overlap_reason', '')), '');
  v_who text := coalesce((select full_name from users where id = p_by), 'An Admin');
  v_with uuid[];
  v_others text[];
  v_id uuid;
begin
  if p_by is null or not app.user_is_admin(p_by) then raise exception 'Only an Admin allows two bookings on one car at the same time' using errcode = '42501'; end if;
  select * into b from bookings
   where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', p ->> 'booking_number', '')))
   for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_on then
    if v_reason is null or length(v_reason) < 5 then
      raise exception 'Say why the bookings overlap (at least 5 characters): it is kept on both bookings' using errcode = '22023';
    end if;
    v_with := app.booking_blockers(b.id);
    if cardinality(v_with) = 0 then
      raise exception 'No other booking holds this car for these dates: there is nothing to allow' using errcode = '22023';
    end if;
    update bookings set overlap_override_at = now(), overlap_override_by = p_by, overlap_override_reason = v_reason, overlap_override_with = v_with where id = b.id;
  else
    if b.overlap_override_at is null then return jsonb_build_object('booking_number', b.booking_number, 'on', false, 'already', true); end if;
    -- taking it off: the car must be free again first (else the overlap would stand with no record of why)
    if b.status in ('pending_payment', 'confirmed', 'on_rent') and b.blocks_calendar
       and not app.vehicle_is_available_pre5732(b.vehicle_id, b.pickup_at, b.return_at, b.id) then
      raise exception 'The override stays: % still overlaps this booking. Move or end that booking first',
        coalesce(app.vehicle_blocker(b.vehicle_id, b.pickup_at, b.return_at, b.id), 'another booking') using errcode = '23P01';
    end if;
    v_with := b.overlap_override_with;
    update bookings set overlap_override_at = null, overlap_override_by = null, overlap_override_reason = null, overlap_override_with = '{}' where id = b.id;
  end if;
  select coalesce(array_agg(booking_number order by pickup_at), '{}') into v_others from bookings where id = any (v_with);
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    case when v_on then format('%s allowed this booking to overlap %s on the same car: %s', v_who, array_to_string(v_others, ', '), v_reason)
         else format('%s removed the overlap override', v_who) end, p_by, 'staff');
  foreach v_id in array v_with loop
    perform app.log_booking_event(v_id, 'adjusted', null, null, null,
      case when v_on then format('%s allowed %s to overlap this booking on the same car: %s', v_who, b.booking_number, v_reason)
           else format('%s removed the overlap override of %s', v_who, b.booking_number) end, p_by, 'staff');
  end loop;
  return jsonb_build_object('booking_number', b.booking_number, 'on', v_on, 'reason', case when v_on then v_reason end, 'overlaps', to_jsonb(v_others));
end $$;
revoke all on function app.booking_overlap_allow(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_overlap_allow(uuid, jsonb) to service_role;
comment on function app.booking_overlap_allow(uuid, jsonb) is 'REQ-800 (5732): an Admin allows a booking to overlap another live booking on the same car, with a reason (on false takes it off). Admins only.';

-- ================================================================ 5. revive with the override
alter function app.booking_revive(uuid, jsonb) rename to booking_revive_pre5732;
create function app.booking_revive(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb; v_overlap boolean := nullif(btrim(coalesce(p ->> 'overlap_reason', '')), '') is not null;
begin
  -- overlap_reason: the Admin allows the overlap first; a refusal later in the revive undoes it (one transaction)
  -- only when the car is really taken: a free car revives as before, with no override
  v_overlap := v_overlap and cardinality(app.booking_blockers((select id from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1))) > 0;
  if v_overlap then
    perform app.booking_overlap_allow(p_by, jsonb_build_object('booking', p ->> 'booking', 'reason', p ->> 'overlap_reason'));
  end if;
  v := app.booking_revive_pre5732(p_by, p - 'overlap_reason');
  return v || coalesce(case when v_overlap then jsonb_build_object('overlap_allowed', true) end, '{}'::jsonb);
end $$;
revoke all on function app.booking_revive(uuid, jsonb), app.booking_revive_pre5732(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_revive(uuid, jsonb), app.booking_revive_pre5732(uuid, jsonb) to service_role;

-- ================================================================ 6. the door: the action, and the booking read
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5732;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  if p_call = 'ops_do' and p_name = 'booking_overlap_allow' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.booking_overlap_allow(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  v := app.door_pre5732(p_user, p_aal, p_call, p_name, p);
  -- the booking page: the overlaps an Admin allowed, on both bookings
  if p_name = 'booking' and p_call in ('admin_read', 'ops_read', 'va_read') and jsonb_typeof(v) = 'object' and (v ->> 'id') is not null then
    v := v || jsonb_build_object('overlaps', app.booking_overlaps((v ->> 'id')::uuid),
      'overlap_override_at', (select overlap_override_at from bookings where id = (v ->> 'id')::uuid));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5732(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 7. the connector's tool
alter function app.api_action(text) rename to api_action_pre5732;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'allow_booking_overlap' then '{"call":"ops_do","name":"booking_overlap_allow","target":"booking"}'::jsonb
    else app.api_action_pre5732(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre5732(text)'::regprocedure);
