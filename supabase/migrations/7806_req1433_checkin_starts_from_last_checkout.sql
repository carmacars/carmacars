-- REQ-1433 (Dec 26): a check-in starts from the car's last check-out. The renter says it is accurate or uploads their own;
-- staff can do either. Nothing here writes a reading to a booking by itself, so no km or fuel is charged against a reading
-- the renter has not accepted.

-- the car's last finished report from an earlier booking: its check-out, or its check-in where no check-out was recorded
create or replace function app.handover_carry_source(p_booking uuid) returns public.condition_reports
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select r.* from condition_reports r join bookings b on b.id = p_booking join bookings s on s.id = r.booking_id
   where r.vehicle_id = b.vehicle_id and r.booking_id <> b.id and r.kind in ('pickup', 'return') and r.completed_at is not null
     -- an earlier trip only, and its check-in only once that trip is over (not while the car is still with that renter)
     and s.pickup_at < b.pickup_at and (r.kind = 'return' or s.status in ('returned', 'closed'))
     and (r.odometer_km is not null or exists (select 1 from condition_report_photos p where p.condition_report_id = r.id and p.storage_path is not null and p.shot <> 'licence' and p.shot !~ '^signature' and coalesce(p.angle, '') <> 'selfie'))
   order by s.pickup_at desc, (r.kind = 'return') desc, r.completed_at desc limit 1
$$;

create or replace function app.handover_carry_json(c public.condition_reports) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select jsonb_build_object('found', true, 'report_id', c.id, 'kind', c.kind, 'completed_at', c.completed_at,
    'odometer_km', c.odometer_km, 'fuel_pct', c.fuel_pct,
    'photos', coalesce((select jsonb_agg(jsonb_build_object('bucket', ph.storage_bucket, 'path', ph.storage_path, 'shot', ph.shot, 'angle', ph.angle) order by ph.seq)
                          from (select * from condition_report_photos x
                                 where x.condition_report_id = c.id and x.storage_path is not null
                                   and x.shot <> 'licence' and x.shot !~ '^signature' and coalesce(x.angle, '') <> 'selfie'
                                 order by x.seq limit 40) ph), '[]'::jsonb))
$$;

create or replace function app.handover_reuse_source(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  b bookings;
  v_kind text := p ->> 'kind';
  c condition_reports;
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if v_kind not in ('pickup', 'return') then raise exception 'Say check-in (pickup) or check-out (return)' using errcode = '22023'; end if;
  select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) limit 1;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_kind = 'return' then
    select * into c from condition_reports r
     where r.booking_id = b.id and r.kind = 'pickup' and r.completed_at is not null
     order by r.completed_at desc limit 1;
  else
    c := app.handover_carry_source(b.id);
  end if;
  if c.id is null then
    return jsonb_build_object('found', false, 'why', case when v_kind = 'return' then 'This booking has no finished check-in to reuse.'
                                                          else 'This car has no finished check-out from an earlier booking to reuse.' end);
  end if;
  return app.handover_carry_json(c) || jsonb_build_object('booking_number', (select x.booking_number from bookings x where x.id = c.booking_id));
end $$;

-- the renter's own: only for their booking, only while it has no check-in of its own, and never the earlier renter's number
create or replace function public.server_renter_carry_source(p_by uuid, p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare c condition_reports;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  if exists (select 1 from bookings b where b.id = p_booking and (b.status not in ('pending_payment', 'confirmed', 'on_rent') or b.odometer_out_km is not null))
     or exists (select 1 from condition_reports r join condition_report_photos ph on ph.condition_report_id = r.id
                 where r.booking_id = p_booking and r.kind = 'pickup' and ph.storage_path is not null) then
    return jsonb_build_object('found', false, 'why', 'This booking has its own check-in.');
  end if;
  -- only near the pickup: a reading weeks early says nothing about the car they will get
  if exists (select 1 from bookings b where b.id = p_booking and b.pickup_at > now() + interval '24 hours') then
    return jsonb_build_object('found', false, 'why', 'Check-in opens 24 hours before pickup.');
  end if;
  c := app.handover_carry_source(p_booking);
  if c.id is null then return jsonb_build_object('found', false, 'why', 'This car has no earlier check-out to start from.'); end if;
  return app.handover_carry_json(c);
end $$;

-- what the renter accepted is said on the pickup report, so an earlier trip's photos never read as this pickup's
create or replace function public.server_renter_carried_note(p_by uuid, p_booking uuid, p_on text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform app.assert_booking_renter(p_booking, p_by);
  update condition_reports set notes = left(concat_ws(' ', notes, 'The renter confirmed the photos and readings of the car''s last check-out of '
      || left(p_on, 40) || ' are accurate: they were taken before this pickup.'), 4000)
   where booking_id = p_booking and kind = 'pickup' and coalesce(notes, '') not like '%renter confirmed the photos%';
end $$;
revoke all on function public.server_renter_carried_note(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.server_renter_carried_note(uuid, uuid, text) to service_role;

-- a check-in saved with no reading of its own says, on the report, what it starts from
create or replace function app.condition_report_carried_note() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare c condition_reports;
begin
  if new.kind <> 'pickup' or new.completed_at is null or (tg_op = 'UPDATE' and old.completed_at is not null) then return new; end if;
  -- the renter's "this is accurate" reaches the report too when the team finishes the check-in later
  if new.booking_id is not null and coalesce(new.notes, '') not like '%renter confirmed the photos%' then
    new.notes := left(concat_ws(' ', new.notes, (select substring(h.note from 'The renter confirmed the photos and readings .*accurate\.') from self_handovers h
                                                  where h.booking_id = new.booking_id and h.kind = 'pickup' and h.note like '%renter confirmed the photos%' limit 1)), 4000);
    new.notes := nullif(new.notes, '');
  end if;
  if new.booking_id is null or new.odometer_km is not null or coalesce(new.notes, '') like '%Starts from the%' then return new; end if;
  c := app.handover_carry_source(new.booking_id);
  if c.id is not null and c.odometer_km is not null then
    new.notes := left(concat_ws(' ', new.notes, format('Starts from the %s of %s: %s km%s. The renter has not confirmed it.',
      case c.kind when 'return' then 'check-out' else 'check-in' end, app.fmt_date(c.completed_at), c.odometer_km,
      coalesce(', fuel ' || c.fuel_pct || '%', ''))), 4000);
  end if;
  return new;
end $$;

revoke all on function app.handover_carry_source(uuid), app.handover_carry_json(public.condition_reports), app.condition_report_carried_note() from public;
revoke all on function public.server_renter_carry_source(uuid, uuid) from public, anon, authenticated;
grant execute on function app.handover_carry_source(uuid), app.handover_carry_json(public.condition_reports), app.condition_report_carried_note(),
  public.server_renter_carry_source(uuid, uuid) to service_role;

-- the trigger last: it locks its table until the file ends
drop trigger if exists condition_report_carried_note on public.condition_reports;
create trigger condition_report_carried_note before insert or update of completed_at on public.condition_reports for each row
  execute function app.condition_report_carried_note();
