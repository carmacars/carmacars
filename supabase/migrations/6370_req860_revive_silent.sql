-- 6370: Revive in silence (REQ-860, owner Dec 11 10:35 Toronto: "They already attempted to sign, and they've already picked up the
-- car and returned them in most cases, so there's no point of a sign and pay link. And they've also already paid ... So you should
-- bypass that and revive them and input them without contacting the renter and sending these links.").
-- ops_do booking_revive {silent: true, signature_override_reason?}: the booking is marked do_not_email BEFORE anything moves, so no
-- renter email or text goes out (the booking is not made an agreement by the auto job either, 0132), the web layer sends no Sign and
-- pay link, and the history says the signature was overridden by an Admin. record_past_trip and record_handover follow as usual.
-- SCHEMA_MARKER 6370. No applied migration is edited.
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

alter function app.booking_revive(uuid, jsonb) rename to booking_revive_pre6370;
create function app.booking_revive(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_silent boolean := coalesce(nullif(p ->> 'silent', '')::boolean, false);
  v_why text := nullif(btrim(coalesce(p ->> 'signature_override_reason', '')), '');
  b bookings;
  v jsonb;
begin
  if not v_silent then return app.booking_revive_pre6370(p_by, p - 'silent' - 'signature_override_reason'); end if;
  if p_by is null or not app.user_is_admin(p_by) then raise exception 'An Admin revives a booking (it records payments)' using errcode = '42501'; end if;
  select * into b from bookings
   where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', p ->> 'booking_number', ''))) for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.status <> 'expired' then
    raise exception 'Booking % is %: only an expired booking is revived', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  update bookings set do_not_email = true where id = b.id;
  v := app.booking_revive_pre6370(p_by, p - 'silent' - 'signature_override_reason');
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, (select status::text from bookings where id = b.id), null,
    format('Revived in silence by %s: the renter was not emailed or texted and got no Sign and pay link; the signature is overridden by the Admin%s',
      coalesce((select full_name from users where id = p_by), 'an Admin'), coalesce(': ' || v_why, '')), p_by, 'staff');
  return v || jsonb_build_object('silent', true);
end $$;
revoke all on function app.booking_revive(uuid, jsonb), app.booking_revive_pre6370(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.booking_revive(uuid, jsonb), app.booking_revive_pre6370(uuid, jsonb) to service_role;
comment on function app.booking_revive(uuid, jsonb) is 'REQ-579, REQ-860 (6370): revive an expired booking on the same number; silent true sends the renter nothing (do_not_email) and overrides the signature.';
