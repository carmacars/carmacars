-- 6408 (REQ-881, Mahad edit 16): "Offers stay open 48 hours. Offers expire too early (some after renter accepted before paying,
-- or after pickup time passed)."
--   1. offer_expiry_hours 48 (an Admin setting already) and offer_unpaid_hold_minutes 2880: an offer is open 48 hours from sent,
--      and an accepted offer waits 48 hours from the acceptance for the payment. Never lower than what was set.
--   2. app.expire_offers no longer closes an offer because its pickup time passed (the rule that cut offers short, and the
--      "least(expiry, pickup)" time). The offer stays open its 48 hours and staff get one Admin To do to move the dates.
-- Answer for Mahad: 48 hours from SENT for an offer; an accepted offer also gets 48 hours from the acceptance.
-- SCHEMA_MARKER 6408.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6408: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table program_settings drop constraint program_settings_offer_unpaid_hold_minutes_check,
  add constraint program_settings_offer_unpaid_hold_minutes_check check (offer_unpaid_hold_minutes >= 0 and offer_unpaid_hold_minutes <= 4320);
alter table program_settings alter column offer_expiry_hours set default 48, alter column offer_unpaid_hold_minutes set default 2880;
update program_settings set offer_expiry_hours = greatest(offer_expiry_hours, 48), offer_unpaid_hold_minutes = greatest(offer_unpaid_hold_minutes, 2880);
select set_config('app.settings_gen', gen_random_uuid()::text, true);

select pg_temp.patch_fn('app.expire_offers(timestamptz)'::regprocedure,
  $o$case when b.offer_expires_at <= p_now then b.offer_expires_at else least(b.offer_expires_at, b.pickup_at) end as offer_expires_at$o$,
  $n$b.offer_expires_at$n$);
select pg_temp.patch_fn('app.expire_offers(timestamptz)'::regprocedure,
  $o$where b.status = 'offered' and (b.offer_expires_at <= p_now
                   or (b.pickup_at <= p_now - interval '2 hours' and coalesce(app.offer_sent_at(b.id, b.current_offer_version), '-infinity') < b.pickup_at))$o$,
  $n$where b.status = 'offered' and b.offer_expires_at <= p_now$n$);
-- the pickup time passed while the offer is open: one To do per offer version (no closing)
select pg_temp.patch_fn('app.expire_offers(timestamptz)'::regprocedure,
  $o$  return n;
end $function$$o$,
  $n$  for r in select b.id, b.booking_number, b.current_offer_version, b.vehicle_id, b.renter_id
             from bookings b
            where b.status = 'offered' and b.pickup_at <= p_now - interval '2 hours' and b.offer_expires_at > p_now
  loop
    perform app.raise_task(p_type => 'offer_pickup_passed',
        p_title => format('Booking %s: the pickup time passed while the offer is still open', r.booking_number),
        p_detail => 'The offer stays open its full time. Move the dates (Edit the offer) so the renter can still accept and pay.',
        p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id,
        p_dedupe => format('offer_pickup_passed:%s:v%s', r.id, r.current_offer_version));
  end loop;
  return n;
end $function$$n$);
