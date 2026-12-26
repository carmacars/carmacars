-- REQ-1433: a renter's check-in held for the team is not asked for again; a second tap added a second row and To do
create or replace function public.server_renter_carry_source(p_by uuid, p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare c condition_reports;
begin
  perform app.assert_booking_renter(p_booking, p_by);
  -- one check-in from the renter: while it waits for the team (or once applied) nothing is asked again
  if exists (select 1 from self_handovers s where s.booking_id = p_booking and s.kind = 'pickup') then
    return jsonb_build_object('found', false, 'held', (select case when bool_or(s.status = 'applied') then 'applied' else 'review' end
        from self_handovers s where s.booking_id = p_booking and s.kind = 'pickup'), 'why', 'We already have your check-in.');
  end if;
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
