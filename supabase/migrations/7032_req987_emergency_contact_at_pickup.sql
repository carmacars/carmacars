-- 7032 (REQ-987): the renter's emergency contact shows to field staff on the pickup or return job.
-- Mahad's edit 17 (Dec 7), scope by the coordinator Dec 11: the emergency contact (the secondary contact of 1302) is "shown to
-- staff on booking and check-in". The booking page has it (BookingExtras.tsx, SecondaryContactCard); the field job screen, where
-- field staff do the check-in, did not. app.field_read('job') now adds booking.emergency_contact: the booking's own contact,
-- else the one on the renter's profile (app.booking_secondary_contact_of), or null. field_read already limits the job to the
-- field staff member it belongs to.
-- No applied migration is edited: app.field_read is wrapped (grants copied).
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

alter function app.field_read(uuid, text, jsonb) rename to field_read_pre7032;
create function app.field_read(p_user uuid, p_what text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.field_read_pre7032(p_user, p_what, p);
begin
  if p_what = 'job' and jsonb_typeof(v -> 'booking') = 'object' then
    v := jsonb_set(v, '{booking,emergency_contact}', coalesce(app.booking_secondary_contact_of((v -> 'booking' ->> 'id')::uuid), 'null'::jsonb));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.field_read(uuid, text, jsonb)'::regprocedure, 'app.field_read_pre7032(uuid, text, jsonb)'::regprocedure);
revoke all on function app.field_read_pre7032(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.field_read_pre7032(uuid, text, jsonb) to service_role;
