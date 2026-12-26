-- REQ-1433: a renter's "this is accurate" reaches the check-in report when the team finishes a held check-in later, once.
create or replace function public.server_renter_carried_note(p_by uuid, p_booking uuid, p_on text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform app.assert_booking_renter(p_booking, p_by);
  update condition_reports set notes = left(concat_ws(' ', notes, 'The renter confirmed the photos and readings of the car''s last check-out of '
      || left(p_on, 40) || ' are accurate: they were taken before this pickup.'), 4000)
   where booking_id = p_booking and kind = 'pickup' and coalesce(notes, '') not like '%renter confirmed the photos%';
end $$;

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
