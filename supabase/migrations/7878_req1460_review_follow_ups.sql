-- 7878 (REQ-1460, review follow-ups). Money landing on a booking cancelled a moment before is told to a person, and the
-- three staff payment paths that still took the booking first now take the car first, the same order as every payment
-- (7856), so they cannot wait on a confirmation of the same car. No data is changed and nothing is sent.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7878: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.paid_no_car_check()'::regprocedure,
  $o$b.status in ('requested', 'offered', 'expired', 'declined')$o$,
  $n$b.status in ('requested', 'offered', 'expired', 'declined', 'cancelled')$n$);

select pg_temp.patch_fn('app.booking_revive(uuid, jsonb)'::regprocedure,
  'if not v_silent then return',
  'perform 1 from vehicles where id = (select vehicle_id from bookings where id::text = p ->> ''booking'' or booking_number = upper(btrim(coalesce(p ->> ''booking'', p ->> ''booking_number'', '''')))) for no key update;
  if not v_silent then return');
select pg_temp.patch_fn('app.offer_reopen_for_edit(uuid, uuid, boolean)'::regprocedure,
  'select * into b from bookings where id = p_booking for update;',
  'perform 1 from vehicles where id = (select vehicle_id from bookings where id = p_booking) for no key update;
  select * into b from bookings where id = p_booking for update;');
select pg_temp.patch_fn('app.record_card_payment(uuid, jsonb)'::regprocedure,
  $o$if v_b is not null and coalesce$o$,
  $n$perform 1 from vehicles where id = (select vehicle_id from bookings where id = v_b) for no key update;
  if v_b is not null and coalesce$n$);
