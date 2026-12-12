-- 6443 (REQ-925; owner Dec 9 2026, a screenshot): "it should be auto added to calendar".
-- Shifts, townhalls, interviews, Admin calls and meetings already ride on their email as a calendar invite (5000, 5472, 6040), so the
-- calendar adds them by itself. The renter's booking confirmation only had an "Add pickup and return to my calendar" link that
-- the renter had to open and import. Now the confirmation carries the invite itself: METHOD:REQUEST, two events (pickup and
-- return, the same UIDs as the link's file, so opening the link too adds nothing twice), the renter as the attendee and
-- hello@carmacars.ca as the organizer. The link stays for people whose mail app does not read invites.
-- app.outbox_inline_files is patched from its live definition. SCHEMA_MARKER 6443.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '6443: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.booking_invite_files(p_booking uuid, p_email text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_car text;
  v_place text;
  v_return text;
  v_seq integer;
  l text[];
  v_at record;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or nullif(btrim(coalesce(p_email, '')), '') is null or b.status not in ('confirmed', 'on_rent') then return '[]'::jsonb; end if;
  v_car := app.vehicle_name(b.vehicle_id);
  v_place := coalesce(nullif(b.pickup_place, ''), (select coalesce(nullif(s.street_address, ''), s.city, 'CarmaCars') from site_settings s limit 1));
  v_return := coalesce(nullif(b.return_place, ''), v_place);
  v_seq := greatest((select count(*) from notification_outbox x where x.booking_id = b.id and x.code = 'renter_booking_confirmed') - 1, 0);
  l := array['BEGIN:VCALENDAR', 'PRODID:-//CarmaCars//Booking//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', 'METHOD:REQUEST'];
  for v_at in select * from (values ('pickup', b.pickup_at, 'Pick up ' || v_car || ' (' || b.booking_number || ')', v_place,
                                     'CarmaCars booking ' || b.booking_number || '. Bring your original licence and the card you paid with.'),
                                    ('return', b.return_at, 'Return ' || v_car || ' (' || b.booking_number || ')', v_return,
                                     'CarmaCars booking ' || b.booking_number || '. Return it with the same fuel or charge.')) t(kind, starts, title, place, details) loop
    l := l || array['BEGIN:VEVENT', 'UID:' || b.booking_number || '-' || v_at.kind || '@carmacars.ca', 'SEQUENCE:' || v_seq, 'DTSTAMP:' || app.ics_utc(now()),
                    'DTSTART:' || app.ics_utc(v_at.starts), 'DTEND:' || app.ics_utc(v_at.starts + interval '30 minutes')]
         || app.ics_fold('SUMMARY:' || app.ics_esc(v_at.title)) || app.ics_fold('LOCATION:' || app.ics_esc(v_at.place))
         || app.ics_fold('DESCRIPTION:' || app.ics_esc(v_at.details)) || app.ics_fold('ORGANIZER;CN=CarmaCars:mailto:hello@carmacars.ca')
         || app.ics_fold('ATTENDEE;CN="' || replace(coalesce(nullif(btrim(p_name), ''), btrim(p_email)), '"', '') || '";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:' || btrim(p_email))
         || array['STATUS:CONFIRMED', 'TRANSP:OPAQUE', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' || app.ics_esc(v_at.title), 'TRIGGER:-PT2H', 'END:VALARM', 'END:VEVENT'];
  end loop;
  l := l || array['END:VCALENDAR'];
  return jsonb_build_array(jsonb_build_object('filename', b.booking_number || '.ics', 'content_type', 'text/calendar; method=REQUEST; charset=UTF-8',
                                              'content', array_to_string(l, E'\r\n') || E'\r\n'));
end $$;
revoke all on function app.booking_invite_files(uuid, text, text) from public, anon, authenticated;
grant execute on function app.booking_invite_files(uuid, text, text) to service_role;

select pg_temp.patch_fn('app.outbox_inline_files(uuid)'::regprocedure,
  $o$  if o.id is null then return '[]'::jsonb; end if;$o$,
  $n$  if o.id is null then return '[]'::jsonb; end if;
  -- REQ-925 (6443): the booking confirmation carries the renter's invite itself
  if o.code = 'renter_booking_confirmed' and o.booking_id is not null then
    return app.booking_invite_files(o.booking_id, o.to_address, o.to_name);
  end if;$n$);
