-- 7351 (REQ-1233, REQ-1243, REQ-1244; Abbas, Dec 16 2026 02:06 UTC, built Dec 21).
--   1. REQ-1233: the caller pop-up lists the caller's bookings, not only the active or next one: app.caller_renter gets
--      "bookings" (the open ones first, then the latest, at most 6) so each number links to its booking.
--   2. REQ-1243: "daily rates are editable the same way that fees are, even when a booking is with a customer already".
--      Edit the booking (booking_staff_edit) takes changes.daily_rate_cents: the rental charge becomes that rate times the
--      booked days (the new days when the dates change in the same edit), as a rental charge typed by hand, and the
--      booking's daily rate is the rate typed. Typing the daily rate and the whole-trip rental charge together is refused.
--   3. REQ-1244: the cars of a booking as a timeline (ops_read booking_cars): each car the renter had or will have, from and
--      to, the days and the rental share of each (the days of app.booking_segments, 0025, which owner statements use), the
--      owner of each car (Admin only), and the one deposit of the booking.
-- No applied migration is edited: booking_staff_edit is wrapped, caller_renter is replaced whole (it was one select), the
-- door gets one block (patched in place; the patch refuses when the text is not found).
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

-- ================================================================ 1. the caller's bookings (REQ-1233)
create or replace function app.caller_renter(p_renter uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', r.id, 'name', r.legal_name, 'identity_status', r.identity_status, 'is_blocked', r.is_blocked,
    'booking', (select jsonb_build_object('number', b.booking_number, 'status', b.status, 'car', app.vehicle_name(b.vehicle_id),
                  'pickup_at', b.pickup_at, 'return_at', b.return_at,
                  'active', b.status::text = 'on_rent' or (b.status::text = 'confirmed' and b.pickup_at <= now()))
                  from bookings b where b.id = x.bid),
    'bookings', coalesce((select jsonb_agg(jsonb_build_object('number', q.booking_number, 'status', q.status, 'car', app.vehicle_name(q.vehicle_id),
                  'pickup_at', q.pickup_at, 'return_at', q.return_at) order by q.open desc, q.pickup_at desc)
                  from (select b.*, b.status::text in ('on_rent', 'confirmed', 'pending_payment', 'offered', 'requested') as open
                          from bookings b where b.renter_id = r.id and not coalesce(b.is_placeholder, false)
                           and b.status::text not in ('cancelled', 'expired', 'declined')
                         order by (b.status::text in ('on_rent', 'confirmed', 'pending_payment', 'offered', 'requested')) desc, b.pickup_at desc limit 6) q), '[]'::jsonb),
    'balance', app.caller_balance(r.id),
    'deposit', app.caller_deposit(x.bid),
    'requests', app.caller_requests(r.id),
    'notes', app.renter_notes_list(r.id, 3),
    'notes_count', (select count(*) from renter_notes n where n.renter_id = r.id and n.removed_at is null))
    from renters r cross join lateral (select app.caller_booking(r.id) as bid) x
   where r.id = p_renter
$$;

-- ================================================================ 2. the daily rate of a booking in an edit (REQ-1243)
alter function app.booking_staff_edit(uuid, jsonb) rename to booking_staff_edit_pre7351;
create function app.booking_staff_edit(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c jsonb := coalesce(p -> 'changes', '{}'::jsonb);
  b bookings;
  v_daily bigint;
  v_from timestamptz;
  v_to timestamptz;
  v_days integer;
  r jsonb;
begin
  if jsonb_typeof(c) <> 'object' or not (c ? 'daily_rate_cents') then
    return app.booking_staff_edit_pre7351(p_by, p);
  end if;
  v_daily := nullif(c ->> 'daily_rate_cents', '')::bigint;
  if v_daily is null or v_daily < 0 then raise exception 'The daily rate is 0 or more' using errcode = '22023'; end if;
  if nullif(c ->> 'rental_charge_cents', '') is not null then
    raise exception 'Type the daily rate or the rental charge for the whole trip, not both' using errcode = '22023';
  end if;
  select * into b from bookings x where x.id::text = p ->> 'booking' or x.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  v_from := coalesce(nullif(c ->> 'pickup_at', '')::timestamptz, b.pickup_at);
  v_to := coalesce(nullif(c ->> 'return_at', '')::timestamptz, b.return_at);
  if v_to <= v_from then raise exception 'The return must be after the pickup: check both dates and times' using errcode = '22023'; end if;
  v_days := case when v_from <> b.pickup_at or v_to <> b.return_at then public.calc_billable_days(v_from, v_to) else b.billable_days end;
  r := app.booking_staff_edit_pre7351(p_by, jsonb_set(p, '{changes}', (c - 'daily_rate_cents') || jsonb_build_object('rental_charge_cents', round(v_daily * greatest(v_days, 1))::bigint)));
  -- the rates stored on a confirmed booking are fixed by a trigger (0011); this edit is the one way to change the daily rate (the
  -- same flag as a change of car, 0910, for this booking only)
  perform set_config('app.car_change', b.id::text, true);
  update bookings set daily_rate_cents = v_daily where id = b.id;
  perform set_config('app.car_change', '', true);
  return r;
end $$;
select pg_temp.copy_grants('app.booking_staff_edit(uuid, jsonb)'::regprocedure, 'app.booking_staff_edit_pre7351(uuid, jsonb)'::regprocedure);

-- ================================================================ 3. the cars of a booking (REQ-1244)
create function app.booking_cars_view(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_admin boolean := coalesce(app.user_is_admin(p_by), false);
  v_segs jsonb;
  v_n integer;
begin
  if not (app.user_is_staff(p_by) or app.user_is_field(p_by)) then raise exception 'Not permitted' using errcode = '42501'; end if;
  select * into b from bookings x where x.id::text = p ->> 'booking' or x.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select count(*) into v_n from app.booking_segments(b.id);
  -- the rental is shared by days; the last car takes the rounding, so the shares add up to the rental
  with seg as (
    select s.*, v.plate, round(b.rental_charge_cents::numeric * s.days / nullif(b.billable_days, 0))::bigint as share
      from app.booking_segments(b.id) s join vehicles v on v.id = s.vehicle_id),
  tot as (select coalesce(sum(share) filter (where not is_last), 0) as t from seg)
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'seq', s.seq, 'vehicle_id', s.vehicle_id, 'car', app.vehicle_name(s.vehicle_id), 'plate', s.plate,
           'from', s.starts_at, 'to', s.ends_at, 'days', s.days, 'is_last', s.is_last, 'current', s.vehicle_id = b.vehicle_id and s.is_last,
           'rental_cents', case when s.is_last then b.rental_charge_cents - tot.t else s.share end,
           'owner', case when v_admin then (select coalesce(nullif(o.corporation_name, ''), o.legal_name) from owners o where o.id = s.owner_id) end,
           'mode', case when v_admin then s.management_mode::text end,
           'reason', (select w.reason from booking_vehicle_swaps w where w.booking_id = b.id and w.swapped_at > b.pickup_at and w.to_vehicle_id = s.vehicle_id
                       and s.starts_at = w.swapped_at order by w.swapped_at limit 1))) order by s.seq), '[]'::jsonb)
    into v_segs
    from seg s cross join tot;
  return jsonb_build_object('booking', b.booking_number, 'status', b.status, 'cars', v_n, 'segments', v_segs,
    'deposit_cents', b.deposit_cents, 'deposit', app.catchup_deposit_word(b), 'billable_days', b.billable_days, 'rental_cents', b.rental_charge_cents);
end $$;
revoke all on function app.booking_cars_view(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_cars_view(uuid, jsonb) to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7351: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure,
  $o$begin
  if p_call = 'admin_do' and p_name = 'booking_undo_return'$o$,
  $n$begin
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'booking_cars' then
    perform app.door_begin(p_user, p_aal);
    return app.booking_cars_view(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call = 'admin_do' and p_name = 'booking_undo_return'$n$);
