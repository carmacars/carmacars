-- 6564 (REQ-1041): a partner's car that is booked or out must have its plate on file.
-- Abbas, Dec 12 2026: "every single car's license plate is on file", partner cars included. 5212 left a partner's car (supply_type
-- partner) out of every plate rule, so 104 cars of 01 Motors and 29 of Sauga City have none, and CC-10688, CC-10690, CC-10019 and
-- CC-10036 are on rent without one. Now a partner's car needs its plate as soon as it has a booking in progress (waiting for
-- payment, confirmed or on rent):
--   1. app.partner_car_booked(vehicle): the car has such a booking.
--   2. app.plate_needed and app.plate_block (5212) count a booked partner car: it gets the To do "Plate needed" (in the Admin
--      queue, not Fleet's: Admin gets the plate from the partner), the pickup checklist lists "plate" and the car cannot be
--      handed over without it (an Admin's override stays as 5621, REQ-775, the owner's own Dec 5 decision).
--      A partner's car with no booking stays out of the rule (no To do, publishing as before).
--   3. A booking that turns into one of those states raises the To do for its car; the cars already booked get it now.
--   4. The partner portal asks for it: the home page tile "Add the plate" (web, owner/page.tsx) and the car page's step.
-- No applied migration is edited: functions are patched in place (the patch refuses when the text is not found).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6564: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.partner_car_booked(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from bookings b where b.vehicle_id = p_vehicle and b.status in ('pending_payment', 'confirmed', 'on_rent')
                   and not coalesce(b.is_placeholder, false))
$$;

select pg_temp.patch_fn('app.plate_needed(vehicles)'::regprocedure,
  $o$coalesce(v.supply_type, '') <> 'partner'$o$,
  $n$(coalesce(v.supply_type, '') <> 'partner' or app.partner_car_booked(v.id))$n$);
select pg_temp.patch_fn('app.plate_block(uuid, text)'::regprocedure,
  $o$coalesce(v.supply_type, '') <> 'partner'$o$,
  $n$(coalesce(v.supply_type, '') <> 'partner' or app.partner_car_booked(v.id))$n$);
select pg_temp.patch_fn('app.plate_step_sync(uuid, boolean)'::regprocedure,
  $o$p_queue => 'fleet'$o$,
  $n$p_queue => case when v.supply_type = 'partner' then 'admin' else 'fleet' end$n$);
select pg_temp.patch_fn('app.plate_step_sync(uuid, boolean)'::regprocedure,
  $o$else 'Add it on the car page. ' end),$o$,
  $n$when v.supply_type = 'partner' then 'The car is booked: get the plate from the partner (their portal asks for it) and add it on the car page. '
                              else 'Add it on the car page. ' end),$n$);

create function app.plate_booking_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status in ('pending_payment', 'confirmed', 'on_rent') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    perform app.plate_step_sync(new.vehicle_id, false);
  end if;
  return null;
end $$;
create trigger bookings_plate_step after insert or update of status on bookings
  for each row execute function app.plate_booking_trg();

-- the partner cars already booked or out
do $$
declare r record;
begin
  for r in select v.id from vehicles v where v.supply_type = 'partner' and app.plate_needed(v) loop
    perform app.plate_step_sync(r.id, false);
  end loop;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('partner_car_booked', 'plate_booking_trg') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- SCHEMA_MARKER 6564
