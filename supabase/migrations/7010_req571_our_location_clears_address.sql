-- 7010 (REQ-571, owner Dec 3: "on the offer it still showed the delivery address instead of our address").
-- Cause: app.apply_booking_places kept the old place text when a leg changed to "our location". The offer forms send the
-- address box as it was (the delivery address), and an empty box fell back to the booking's place, so a booking whose
-- delivery was removed stayed "our_location" with the customer's address as its place. The offer page, the app, the
-- offer email ({{pickup_place}}, app.booking_leg_place) and the staff previews all print the place first, so they showed
-- the delivery address.
--   1. A leg at our location has no place of its own: the place is cleared, and every reader shows the CarmaCars address
--      (app.booking_leg_place, features/portal/our-place.ts).
--   2. Bookings still open (a request, an offer, waiting for payment, confirmed) that carry such a stale address are
--      cleared once, with a line on each booking's history. Past trips keep their record.
-- No applied migration is edited: the function is patched in place.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7010: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.apply_booking_places(uuid, jsonb)'::regprocedure,
  $o$    elsif v_kind = 'our_location' then
      v_method := case leg when 'pickup' then 'collected' else 'returned' end;$o$,
  $n$    elsif v_kind = 'our_location' then
      -- REQ-571 (7010): our location has no place of its own; the readers show the CarmaCars address
      v_place := null;
      v_method := case leg when 'pickup' then 'collected' else 'returned' end;$n$);

do $$
declare r record;
begin
  for r in
    select b.id, b.status::text as st,
           (b.pickup_location_kind = 'our_location' and b.pickup_method = 'collected' and b.pickup_place is not null) as fix_pickup,
           (b.return_location_kind = 'our_location' and b.return_method = 'returned' and b.return_place is not null) as fix_return
      from bookings b
     where b.status::text in ('requested', 'offered', 'pending_payment', 'confirmed')
       and ((b.pickup_location_kind = 'our_location' and b.pickup_method = 'collected' and b.pickup_place is not null)
         or (b.return_location_kind = 'our_location' and b.return_method = 'returned' and b.return_place is not null))
  loop
    update bookings set pickup_place = case when r.fix_pickup then null else pickup_place end,
                        return_place = case when r.fix_return then null else return_place end
     where id = r.id;
    perform app.log_booking_event(r.id, 'adjusted', r.st, r.st, null,
      'Our location: the old delivery address was taken off the place (REQ-571); the booking shows the CarmaCars address', null, 'system');
  end loop;
end $$;
