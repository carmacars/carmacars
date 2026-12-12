-- 6646 (REQ-1068, amends REQ-1041): a partner's car needs no plate.
-- Abbas, Dec 12 2026: "Sauga city and 01 motors don't need to give us plates, that's unnecessary".
-- 6564 made a booked partner car need its plate (the To do "Plate needed", the pickup block). This undoes 6564: 5212's rule is
-- back (a partner's car is left out of every plate rule), the trigger and helper of 6564 go, and the open "Plate needed"
-- To dos of partner cars close. A plate saved on a partner's car stays. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6646: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.plate_needed(vehicles)'::regprocedure,
  $o$(coalesce(v.supply_type, '') <> 'partner' or app.partner_car_booked(v.id))$o$, $n$coalesce(v.supply_type, '') <> 'partner'$n$);
select pg_temp.patch_fn('app.plate_block(uuid, text)'::regprocedure,
  $o$(coalesce(v.supply_type, '') <> 'partner' or app.partner_car_booked(v.id))$o$, $n$coalesce(v.supply_type, '') <> 'partner'$n$);
select pg_temp.patch_fn('app.plate_step_sync(uuid, boolean)'::regprocedure,
  $o$p_queue => case when v.supply_type = 'partner' then 'admin' else 'fleet' end$o$, $n$p_queue => 'fleet'$n$);
select pg_temp.patch_fn('app.plate_step_sync(uuid, boolean)'::regprocedure,
  $o$when v.supply_type = 'partner' then 'The car is booked: get the plate from the partner (their portal asks for it) and add it on the car page. '
                              else 'Add it on the car page. ' end),$o$, $n$else 'Add it on the car page. ' end),$n$);

drop trigger bookings_plate_step on bookings;
drop function app.plate_booking_trg();
drop function app.partner_car_booked(uuid);

update tasks t set status = 'done', completed_at = now(), completion_note = 'A partner''s car needs no plate (REQ-1068)'
 where t.task_type = 'plate_needed' and t.status in ('open', 'in_progress', 'waiting')
   and exists (select 1 from vehicles v where v.id = t.vehicle_id and v.supply_type = 'partner');

-- SCHEMA_MARKER 6646
