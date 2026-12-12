-- REQ-1074 part 2 (Dec 12): the Admin's "Preview as" demo accounts show a full portal, and nothing of theirs reaches a real
-- list. After 6653 the demo staff were no longer suspended but still opened on Welcome, the demo renter had no booking
-- (so the licence upload could not be shown) and no demo staff had a meeting (so the meetings card never showed).
--   1. The staff agreement gate skips test accounts, as the onboarding gate already does (1151): a test account signs
--      nothing real, so no agreement record is faked.
--   2. app.preview_demo_refresh, run now and every day at 06:20 UTC: the demo renter (verify-signin@carmacars.ca) keeps one
--      request on a sample car (the Sample Owner's) a week ahead, and the demo staff (the verify-* staff of Preview as)
--      keep one sample meeting in the next days. Both are moved forward when they get close, never piled up.
--   3. A demo booking (a test renter's booking on a sample car) is left out of the Admin and staff request list, the
--      booking search and both calendars; a meeting organised by a test account is left out of the Admins' "all
--      meetings" list. The owner portal only ever shows the Sample Owner's own cars; reports already leave test renters
--      out (booking_is_test). Real records are unchanged.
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

-- ================================================================ 1. the agreement gate skips test accounts
create or replace function app.agreement_locked(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((app.settings()).staff_agreement_gate, false) and app.staff_is_member(p_user)
     and not app.staff_is_test(p_user)
     and not app.staff_agreement_signed(p_user)
     and exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.agreement_waived_at is null
                  and coalesce(sp.agreement_lock_from, '-infinity'::timestamptz) <= now())
$$;

-- ================================================================ 3a. what a demo record is
create or replace function app.booking_is_preview_demo(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_booking is not null and exists (
    select 1 from bookings b join vehicles v on v.id = b.vehicle_id
     where b.id = p_booking and v.is_sample and app.renter_is_test(b.renter_id))
$$;
revoke all on function app.booking_is_preview_demo(uuid) from public, anon, authenticated;
grant execute on function app.booking_is_preview_demo(uuid) to service_role;

-- ================================================================ 2. the demo data, kept fresh
create or replace function app.preview_demo_refresh(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_renter uuid;
  v_vehicle uuid;
  v_rates jsonb;
  v_booking uuid;
  v_pickup timestamptz := ((p_now at time zone 'America/Toronto')::date + 7 + time '10:00') at time zone 'America/Toronto';
  v_return timestamptz := ((p_now at time zone 'America/Toronto')::date + 10 + time '10:00') at time zone 'America/Toronto';
  v_days integer;
  v_rate record;
  v_staff uuid[];
  v_org uuid;
  v_meeting uuid;
  v_start timestamptz := ((p_now at time zone 'America/Toronto')::date + 1 + time '10:00') at time zone 'America/Toronto';
  v_out jsonb := '{}'::jsonb;
begin
  -- the demo renter's request
  select r.id into v_renter from renters r join users u on u.id = r.user_id
   where lower(u.email) = 'verify-signin@carmacars.ca' and app.renter_is_test(r.id) order by r.created_at limit 1;
  select v.id, c.data -> 'rates' into v_vehicle, v_rates from vehicles v
    join owners o on o.id = v.owner_id and lower(o.email) = 'sample.owner@example.test'
    left join sample_car_catalogue c on upper(c.data ->> 'vin') = upper(v.vin)
   where v.is_sample and v.retired_at is null order by (c.data ->> 'rates') is null, c.sort_order nulls last, v.created_at limit 1;
  if v_renter is not null and v_vehicle is not null then
    select b.id into v_booking from bookings b join vehicles v on v.id = b.vehicle_id
     where b.renter_id = v_renter and v.is_sample and b.status = 'requested' order by b.created_at desc limit 1;
    v_days := public.calc_billable_days(v_pickup, v_return);
    select * into v_rate from public.calc_rental_charge(v_pickup, v_days, coalesce((v_rates ->> 'daily')::bigint, 5900),
      coalesce((v_rates ->> 'weekend')::bigint, 6900), coalesce((v_rates ->> 'weekly')::bigint, 35000), coalesce((v_rates ->> 'monthly')::bigint, 115000));
    -- the local seed's exception to "no booking on a sample car" (0065), for this one demo request
    perform set_config('app.request_id', 'seed', true);
    if v_booking is null then
      insert into bookings (booking_number, booking_type, status, vehicle_id, renter_id, booked_at, pickup_at, return_at, original_return_at,
          billable_days, daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, rate_applied, daily_days, weekend_days,
          rental_charge_cents, discount_cents, km_allowance_per_day, km_allowance_total, overage_cents_per_km, deposit_cents,
          subtotal_at_booking_cents, hst_at_booking_cents, total_due_at_booking_cents)
      values ('CC-' || nextval('booking_number_seq'), 'standard', 'requested', v_vehicle, v_renter, p_now, v_pickup, v_return, v_return,
          v_days, coalesce((v_rates ->> 'daily')::bigint, 5900), coalesce((v_rates ->> 'weekend')::bigint, 6900),
          coalesce((v_rates ->> 'weekly')::bigint, 35000), coalesce((v_rates ->> 'monthly')::bigint, 115000),
          v_rate.rate_applied, v_rate.daily_days, v_rate.weekend_days, v_rate.rental_charge_cents, 0, 200, 200 * v_days, 35, 50000,
          v_rate.rental_charge_cents, public.calc_hst(v_rate.rental_charge_cents), v_rate.rental_charge_cents + public.calc_hst(v_rate.rental_charge_cents))
      returning id into v_booking;
      v_out := v_out || jsonb_build_object('booking', 'added');
    elsif (select b.pickup_at < p_now + interval '3 days' from bookings b where b.id = v_booking) then
      update bookings set pickup_at = v_pickup, return_at = v_return, original_return_at = v_return where id = v_booking;
      v_out := v_out || jsonb_build_object('booking', 'moved');
    end if;
    perform set_config('app.request_id', '', true);
  end if;

  -- the demo staff's sample meeting
  select array_agg(u.id order by u.email) into v_staff from users u
   where lower(u.email) in ('verify-va-sales@carmacars.ca', 'verify-va-cs@carmacars.ca', 'verify-va-finance@carmacars.ca',
                            'verify-va-fleet@carmacars.ca', 'verify-field@carmacars.ca')
     and app.staff_is_test(u.id) and app.meeting_member(u.id);
  if coalesce(array_length(v_staff, 1), 0) > 0 then
    v_org := coalesce((select id from users where lower(email) = 'verify-va-cs@carmacars.ca' and id = any (v_staff)), v_staff[1]);
    if not exists (select 1 from meetings m where m.organizer_id = v_org and m.status = 'booked'
                    and m.starts_at > p_now and m.starts_at < p_now + interval '6 days') then
      insert into meetings (title, mode, starts_at, ends_at, organizer_id, booked_by, note, staff_reminded_at, created_by)
      values ('Sample meeting', 'video', v_start, v_start + interval '30 minutes', v_org, 'staff', 'A sample for Preview as', p_now, v_org)
      returning id into v_meeting;
      insert into meeting_people (meeting_id, user_id) select v_meeting, x from unnest(v_staff) x on conflict do nothing;
      v_out := v_out || jsonb_build_object('meeting', 'added');
    end if;
  end if;
  return v_out;
end $$;
revoke all on function app.preview_demo_refresh(timestamptz) from public, anon, authenticated;
grant execute on function app.preview_demo_refresh(timestamptz) to service_role;

-- ================================================================ 3b. demo records stay out of real lists
alter function app.admin_requests(uuid, jsonb) rename to admin_requests_pre6654;
create function app.admin_requests(p_admin uuid, p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb)
    from jsonb_array_elements(app.admin_requests_pre6654(p_admin, p)) with ordinality t(x, n)
   where app.staff_is_test(p_admin) or not ((x ->> 'id') ~ '^[0-9a-f-]{36}$' and app.booking_is_preview_demo((x ->> 'id')::uuid))
$$;
select pg_temp.copy_grants('app.admin_requests(uuid, jsonb)'::regprocedure, 'app.admin_requests_pre6654(uuid, jsonb)'::regprocedure);

alter function app.bookings_search(uuid, jsonb) rename to bookings_search_pre6654;
create function app.bookings_search(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb)
    from jsonb_array_elements(app.bookings_search_pre6654(p_user, p)) with ordinality t(x, n)
   where app.staff_is_test(p_user) or not app.booking_is_preview_demo(nullif(x ->> 'id', '')::uuid)
$$;
select pg_temp.copy_grants('app.bookings_search(uuid, jsonb)'::regprocedure, 'app.bookings_search_pre6654(uuid, jsonb)'::regprocedure);

alter function app.admin_calendar(timestamptz, timestamptz, uuid) rename to admin_calendar_pre6654;
create function app.admin_calendar(p_from timestamptz, p_to timestamptz, p_vehicle uuid default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select c || jsonb_build_object('vehicles', coalesce((
    select jsonb_agg(v || jsonb_build_object('entries', coalesce((
             select jsonb_agg(e order by k) from jsonb_array_elements(coalesce(v -> 'entries', '[]'::jsonb)) with ordinality q(e, k)
              where not app.booking_is_preview_demo(nullif(e ->> 'booking_id', '')::uuid)), '[]'::jsonb)) order by n)
      from jsonb_array_elements(coalesce(c -> 'vehicles', '[]'::jsonb)) with ordinality t(v, n)), '[]'::jsonb))
    from (select app.admin_calendar_pre6654(p_from, p_to, p_vehicle) as c) s
$$;
select pg_temp.copy_grants('app.admin_calendar(timestamptz, timestamptz, uuid)'::regprocedure, 'app.admin_calendar_pre6654(timestamptz, timestamptz, uuid)'::regprocedure);

do $do$
declare r text := pg_get_function_result('app.master_calendar(timestamptz, timestamptz)'::regprocedure);
begin
  execute 'alter function app.master_calendar(timestamptz, timestamptz) rename to master_calendar_pre6654';
  execute format($f$create function app.master_calendar(p_from timestamptz, p_to timestamptz) returns %s
    language sql stable security definer set search_path = public, app, pg_temp as $b$
      select * from app.master_calendar_pre6654(p_from, p_to) m where not app.booking_is_preview_demo(m.booking_id)
    $b$ $f$, r);
end $do$;
select pg_temp.copy_grants('app.master_calendar(timestamptz, timestamptz)'::regprocedure, 'app.master_calendar_pre6654(timestamptz, timestamptz)'::regprocedure);

-- 3c. the Admins' "all meetings" list leaves out a test account's meeting (a test account still sees its own)
create or replace function app.meetings_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  v_all boolean := coalesce(p ->> 'scope', 'mine') = 'all' and app.user_is_admin(p_by);
  v_test boolean := app.staff_is_test(p_by);
begin
  if not app.meeting_member(p_by) then raise exception 'Meetings are for Admins and staff' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', p_by, 'admin', app.user_is_admin(p_by), 'scope', case when v_all then 'all' else 'mine' end,
    'upcoming', coalesce((select jsonb_agg(x.v order by x.st) from (
                           select app.meeting_view(m, p_by) as v, m.starts_at as st from meetings m
                            where m.ends_at > now() - interval '60 minutes' and (m.status = 'booked' or m.cancelled_at > now() - interval '2 days')
                              and (v_all or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by))
                              and (v_test or not app.staff_is_test(m.organizer_id))
                            order by m.starts_at limit 200) x), '[]'::jsonb),
    'past', coalesce((select jsonb_agg(x.v order by x.st desc) from (
                       select app.meeting_view(m, p_by) as v, m.starts_at as st from meetings m
                        where m.ends_at <= now() - interval '60 minutes' and m.starts_at > now() - interval '30 days' and m.status = 'booked'
                          and (v_all or exists (select 1 from meeting_people mp where mp.meeting_id = m.id and mp.user_id = p_by))
                          and (v_test or not app.staff_is_test(m.organizer_id))
                        order by m.starts_at desc limit 50) x), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', app.meeting_name(u.id), 'admin', app.user_is_admin(u.id)) order by app.meeting_name(u.id))
                          from users u where u.status = 'active' and u.id <> p_by and app.meeting_member(u.id) and not app.staff_is_test(u.id)), '[]'::jsonb),
    'hours', app.meeting_hours_of(p_by),
    'minutes', s.meeting_minutes, 'days_ahead', s.meeting_days_ahead, 'in_site', app.calls_in_site());
end $$;

-- ================================================================ run now, then every day
select app.preview_demo_refresh();
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the Preview as demo refresh is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req1074-preview-demo', '20 6 * * *', $q$select app.preview_demo_refresh()$q$);
end $$;
